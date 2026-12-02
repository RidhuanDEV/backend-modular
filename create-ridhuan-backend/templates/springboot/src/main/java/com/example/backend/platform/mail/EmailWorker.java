package com.example.backend.platform.mail;

import com.example.backend.config.Settings;
// @feature:otel:start
import com.example.backend.platform.observability.Telemetry;
// @feature:otel:end
import io.micrometer.core.instrument.MeterRegistry;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.context.SmartLifecycle;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

@Component
public class EmailWorker implements SmartLifecycle {
  private final Settings settings;
  private final EmailJobs jobs;
  private final JavaMailSender sender;
  private final MeterRegistry metrics;
  // @feature:otel:start
  private final Telemetry telemetry;
  // @feature:otel:end
  private final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(2);
  private final ExecutorService deliveries;
  private final Semaphore capacity;
  private final AtomicBoolean running = new AtomicBoolean();

  public EmailWorker(
      Settings settings,
      EmailJobs jobs,
      JavaMailSender sender,
      MeterRegistry metrics
          // @feature:otel:start
          ,
      Telemetry telemetry
      // @feature:otel:end
      ) {
    // @feature:otel:start
    this.telemetry = telemetry;
    // @feature:otel:end
    this.settings = settings;
    this.jobs = jobs;
    this.sender = sender;
    this.metrics = metrics;
    int threads = settings.integer("EMAIL_WORKER_CONCURRENCY", 2, 1, 16);
    deliveries = Executors.newFixedThreadPool(threads);
    capacity = new Semaphore(threads);
  }

  @Override
  public boolean isAutoStartup() {
    return settings.text("app.mode", "http").equals("email-worker");
  }

  @Override
  public void start() {
    running.set(true);
    if (settings.bool("SMTP_ENABLED", false))
      scheduler.scheduleWithFixedDelay(
          this::poll, 0, settings.integer("EMAIL_POLL_SECONDS", 3, 1, 60), TimeUnit.SECONDS);
  }

  private void poll() {
    if (!running.get()) return;
    while (running.get() && capacity.tryAcquire()) {
      EmailJobs.Claim claim;
      try {
        claim = jobs.claim();
      } catch (RuntimeException e) {
        capacity.release();
        metrics.counter("backend.outbox.errors", "operation", "claim").increment();
        return;
      }
      if (claim == null) {
        capacity.release();
        return;
      }
      deliveries.submit(() -> deliver(claim));
    }
  }

  private void deliver(EmailJobs.Claim claim) {
    AtomicBoolean owned = new AtomicBoolean(true);
    ScheduledFuture<?> renewal =
        scheduler.scheduleWithFixedDelay(
            () -> {
              try {
                if (!jobs.renew(claim)) owned.set(false);
              } catch (RuntimeException e) {
                owned.set(false);
              }
            },
            settings.integer("EMAIL_RENEW_SECONDS", 20, 1, 120),
            settings.integer("EMAIL_RENEW_SECONDS", 20, 1, 120),
            TimeUnit.SECONDS);
    if (claim.requestId() != null) org.slf4j.MDC.put("requestId", claim.requestId());
    org.slf4j.MDC.put("jobId", claim.id().toString());
    try {
      boolean traced = false;
      // @feature:otel:start
      traced = true;
      var context = io.opentelemetry.context.Context.root();
      String parent = claim.traceParent();
      if (parent != null && parent.matches("00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]")) {
        var remote =
            io.opentelemetry.api.trace.SpanContext.createFromRemoteParent(
                parent.substring(3, 35),
                parent.substring(36, 52),
                io.opentelemetry.api.trace.TraceFlags.fromHex(parent, 53),
                io.opentelemetry.api.trace.TraceState.getDefault());
        context = context.with(io.opentelemetry.api.trace.Span.wrap(remote));
      }
      try (var scope = context.makeCurrent()) {
        deliverMessage(claim, owned);
      }
      // @feature:otel:end
      if (!traced) deliverMessage(claim, owned);
    } catch (RuntimeException failure) {
      if (owned.get())
        try {
          jobs.finish(claim, false);
        } catch (RuntimeException e) {
          metrics.counter("backend.outbox.errors", "operation", "completion").increment();
        }
      metrics.counter("backend.outbox.deliveries", "status", "retry").increment();
    } finally {
      renewal.cancel(false);
      capacity.release();
      org.slf4j.MDC.remove("requestId");
      org.slf4j.MDC.remove("jobId");
    }
  }

  private void deliverMessage(EmailJobs.Claim claim, AtomicBoolean owned) {
    if (!owned.get()) return;
    String from = settings.text("SMTP_FROM", "noreply@example.com");
    rejectHeaderInjection(from);
    rejectHeaderInjection(claim.recipient());
    rejectHeaderInjection(claim.title());
    String recipient = resolveRecipient(claim.recipient());
    var message = new SimpleMailMessage();
    message.setFrom(from);
    message.setTo(recipient);
    message.setSubject(claim.title());
    message.setText(claim.body());
    boolean observed = false;
    // @feature:otel:start
    observed = true;
    telemetry.observe(
        Telemetry.Operation.email_delivery,
        () -> {
          sender.send(message);
          return true;
        });
    // @feature:otel:end
    if (!observed) sender.send(message);
    if (owned.get()) jobs.finish(claim, true);
    metrics.counter("backend.email.attempts", "status", "sent").increment();
  }

  private static void rejectHeaderInjection(String value) {
    if (value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0 || value.indexOf('\0') >= 0)
      throw new IllegalArgumentException("Invalid email header characters");
  }

  private String resolveRecipient(String recipient) {
    if (settings.text("APP_ENV", "development").equals("production")) return recipient;
    String sink = settings.text("MAIL_SINK_ADDRESS", "").trim();
    if (!sink.isEmpty()) {
      rejectHeaderInjection(sink);
      return sink;
    }
    int at = recipient.lastIndexOf('@');
    String domain = at < 0 ? "" : recipient.substring(at + 1).trim().toLowerCase(Locale.ROOT);
    boolean allowed =
        !domain.isEmpty()
            && Arrays.stream(
                    settings
                        .text(
                            "MAIL_ALLOWED_DOMAINS",
                            "example.com,example.org,example.net,localhost,local.test")
                        .split(","))
                .map(item -> item.trim().toLowerCase(Locale.ROOT))
                .filter(item -> !item.isEmpty())
                .anyMatch(domain::equals);
    if (!allowed)
      throw new IllegalStateException(
          "Non-production email recipient blocked; configure MAIL_SINK_ADDRESS or MAIL_ALLOWED_DOMAINS");
    return recipient;
  }

  @Override
  public void stop() {
    running.set(false);
    deliveries.shutdown();
    try {
      if (!deliveries.awaitTermination(30, TimeUnit.SECONDS)) deliveries.shutdownNow();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      deliveries.shutdownNow();
    }
    scheduler.shutdownNow();
  }

  @Override
  public boolean isRunning() {
    return running.get();
  }

  @Override
  public int getPhase() {
    return 100;
  }
}
