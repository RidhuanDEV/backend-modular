package com.example.backend.platform.http;

import org.jspecify.annotations.Nullable;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.BeanProperty;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.JavaType;
import tools.jackson.databind.ValueDeserializer;

/**
 * For optional fields: they may be missing, but {@code null} is refused. {@code @JsonSetter(nulls =
 * FAIL)} refuses both on a record, which breaks partial updates.
 */
public final class Present extends ValueDeserializer<Object> {
  private final @Nullable JavaType type;

  public Present() {
    this(null);
  }

  private Present(@Nullable JavaType type) {
    this.type = type;
  }

  @Override
  public ValueDeserializer<?> createContextual(
      DeserializationContext context, BeanProperty property) {
    return new Present(property.getType());
  }

  @Override
  public Object deserialize(JsonParser parser, DeserializationContext context) {
    return context.readValue(parser, type);
  }

  @Override
  public Object getNullValue(DeserializationContext context) {
    return context.reportInputMismatch(this, "null is not allowed");
  }

  @Override
  public @Nullable Object getAbsentValue(DeserializationContext context) {
    return null;
  }
}
