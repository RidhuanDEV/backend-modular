package com.example.backend.platform.endpoint;

import com.example.backend.config.Settings;
import com.example.backend.platform.http.*;
import com.example.backend.platform.ratelimit.Quota;
// @feature:auth:start
import com.example.backend.platform.security.Access;
// @feature:auth:end
import jakarta.servlet.http.*;
import java.util.Objects;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.AsyncHandlerInterceptor;

@Component
public class PolicyInterceptor implements AsyncHandlerInterceptor {
  /** JSON only. Uploads follow the multipart limits. */
  private static final long MAX_BODY_BYTES = 1024 * 1024;

  private final EndpointRegistry registry;
  // @feature:auth:start
  private final Access access;
  // @feature:auth:end
  private final Quota quota;
  private final io.micrometer.core.instrument.MeterRegistry metrics;
  private final Settings settings;

  public PolicyInterceptor(
      EndpointRegistry registry,
      // @feature:auth:start
      Access access,
      // @feature:auth:end
      Quota quota,
      io.micrometer.core.instrument.MeterRegistry metrics,
      Settings settings) {
    this.metrics = metrics;
    this.settings = settings;
    this.registry = registry;
    // @feature:auth:start
    this.access = access;
    // @feature:auth:end
    this.quota = quota;
  }

  @Override
  public boolean preHandle(
      HttpServletRequest request, HttpServletResponse response, Object handler) {
    // Completion dispatches must not rerun authorization/quota after stream headers.
    if (request.getDispatcherType() == jakarta.servlet.DispatcherType.ASYNC
        || request.getDispatcherType() == jakarta.servlet.DispatcherType.ERROR) return true;
    if (request.getMethod().equals("OPTIONS")) return true;
    EndpointPolicy annotation =
        handler instanceof HandlerMethod method
            ? method.getMethodAnnotation(EndpointPolicy.class)
            : null;
    EndpointId id =
        annotation == null ? infrastructure(request.getRequestURI()) : annotation.value();
    if (id == null) {
      if (request.getRequestURI().startsWith("/api/"))
        throw new ApiException(404, "Resource not found");
      return true;
    }
    // RequestIdFilter sets the header before any handler runs.
    String requestId = Objects.requireNonNullElse(response.getHeader("X-Request-ID"), "");
    request.setAttribute("endpointMetric", id.wire());
    request.setAttribute("metricStart", System.nanoTime());
    RequestContext.set(new RequestContext.Context(id, requestId));
    MDC.put("endpointId", id.wire());
    var policy = registry.get(id);
    try {
      if ((id == EndpointId.DOCS_SPEC
              || id == EndpointId.DOCS_MODULE_SPEC
              || id == EndpointId.DOCS_UI)
          && !docsEnabled()) throw new ApiException(404, "Resource not found");
      // Authenticated routes are charged per user (the verified JWT subject), anonymous per IP.
      String identity = request.getRemoteAddr();
      // @feature:auth:start
      if (policy.internal()) identity = "user:" + access.actor();
      // @feature:auth:end
      quota.consume(policy.rateLimit(), identity);
      if (request.getContentLengthLong() > MAX_BODY_BYTES && !multipart(request))
        throw new ApiException(413, "Request body too large");
      // @feature:auth:start
      if (policy.internal()) access.require(policy.permission(), policy.live());
      // @feature:auth:end
      if (handler instanceof HandlerMethod method) QueryParameters.check(request, method);
      return true;
    } catch (RuntimeException failure) {
      int status =
          failure instanceof ApiException api
              ? api.status()
              : failure instanceof org.springframework.dao.DataAccessException
                      || failure
                          instanceof
                          org.springframework.transaction.CannotCreateTransactionException
                  ? 503
                  : 500;
      metrics
          .counter(
              "backend.http.requests", "operation", id.wire(), "status", Integer.toString(status))
          .increment();
      clear();
      throw failure;
    }
  }

  private static boolean multipart(HttpServletRequest request) {
    String type = request.getContentType();
    return type != null && type.toLowerCase(java.util.Locale.ROOT).startsWith("multipart/");
  }

  /** API docs reveal every route and schema; off in production unless explicitly enabled. */
  private boolean docsEnabled() {
    return settings.bool(
        "DOCS_ENABLED", !settings.text("APP_ENV", "development").equals("production"));
  }

  private @org.jspecify.annotations.Nullable EndpointId infrastructure(String path) {
    return path.equals("/docs/openapi.json") || path.equals("/docs/openapi.json/swagger-config")
        ? EndpointId.DOCS_SPEC
        : path.equals("/docs") || path.equals("/docs/") || path.startsWith("/swagger-ui")
            ? EndpointId.DOCS_UI
            : null;
  }

  @Override
  public void afterCompletion(
      HttpServletRequest r,
      HttpServletResponse s,
      Object h,
      @org.jspecify.annotations.Nullable Exception e) {
    Object id = r.getAttribute("endpointMetric"), start = r.getAttribute("metricStart");
    if (id instanceof String operation && start instanceof Long begun) {
      metrics
          .counter(
              "backend.http.requests",
              "operation",
              operation,
              "status",
              Integer.toString(s.getStatus()))
          .increment();
      metrics
          .timer("backend.http.duration", "operation", operation)
          .record(System.nanoTime() - begun, java.util.concurrent.TimeUnit.NANOSECONDS);
    }
    clear();
  }

  @Override
  public void afterConcurrentHandlingStarted(
      HttpServletRequest r, HttpServletResponse s, Object h) {
    clear();
  }

  private static void clear() {
    RequestContext.clear();
    MDC.remove("endpointId");
  }
}
