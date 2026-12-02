package com.example.backend.platform.jobs;

import com.example.backend.config.Settings;
// @feature:otel:start
import com.example.backend.platform.observability.Telemetry;
// @feature:otel:end
import java.sql.*;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;
// @feature:otel:start
import org.springframework.beans.factory.annotation.Autowired;
// @feature:otel:end
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Component;

@Component
public final class Db {
  private final JdbcTemplate jdbc;
  private final Settings settings;
  // @feature:otel:start
  private @Nullable Telemetry telemetry;

  // @feature:otel:end

  public Db(JdbcTemplate jdbc, Settings settings) {
    this.jdbc = jdbc;
    this.settings = settings;
  }

  // @feature:otel:start
  @Autowired
  void setTelemetry(Telemetry telemetry) {
    this.telemetry = telemetry;
  }

  // @feature:otel:end

  public int update(String sql, @Nullable Object... args) {
    Supplier<Integer> action = () -> jdbc.update(sql, adapt(args));
    // @feature:otel:start
    Telemetry active = telemetry;
    if (active != null) {
      Supplier<Integer> base = action;
      action = () -> active.observe(Telemetry.Operation.jdbc_mutation, base);
    }
    // @feature:otel:end
    return action.get();
  }

  public <T extends @Nullable Object> List<T> query(
      String sql, RowMapper<T> mapper, @Nullable Object... args) {
    Supplier<List<T>> action = () -> jdbc.query(sql, mapper, adapt(args));
    // @feature:otel:start
    Telemetry active = telemetry;
    if (active != null) {
      Supplier<List<T>> base = action;
      action = () -> active.observe(Telemetry.Operation.jdbc_query, base);
    }
    // @feature:otel:end
    return action.get();
  }

  public long count(String sql, @Nullable Object... args) {
    Supplier<@Nullable Long> action = () -> jdbc.queryForObject(sql, Long.class, adapt(args));
    // @feature:otel:start
    Telemetry active = telemetry;
    if (active != null) {
      Supplier<@Nullable Long> base = action;
      action = () -> active.observe(Telemetry.Operation.jdbc_query, base);
    }
    // @feature:otel:end
    return Objects.requireNonNull(action.get());
  }

  private @Nullable Object[] adapt(@Nullable Object[] args) {
    return Arrays.stream(args)
        .map(
            v ->
                v instanceof UUID uuid && settings.provider() == Settings.Provider.mysql
                    ? uuid.toString()
                    : v instanceof Instant instant ? Timestamp.from(instant) : v)
        .toArray();
  }

  public static UUID uuid(ResultSet row, String field) throws SQLException {
    return UUID.fromString(row.getString(field));
  }

  public static Instant instant(ResultSet row, String field) throws SQLException {
    return Objects.requireNonNull(row.getTimestamp(field)).toInstant();
  }

  public static @Nullable Instant optionalInstant(ResultSet row, String field) throws SQLException {
    Timestamp value = row.getTimestamp(field);
    return value == null ? null : value.toInstant();
  }
}
