package com.example.backend.config;

import static org.junit.jupiter.api.Assertions.*;

import com.example.backend.platform.http.Present;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.DatabindException;
import tools.jackson.databind.annotation.JsonDeserialize;
import tools.jackson.databind.json.JsonMapper;

class PresentTest {
  record Update(
      @JsonDeserialize(using = Present.class) @Nullable UUID roleId,
      @JsonDeserialize(using = Present.class) @Nullable String email) {}

  private static JsonMapper mapper() {
    JsonMapper.Builder builder = JsonMapper.builder();
    new PlatformConfiguration().strictJson().customize(builder);
    return builder.build();
  }

  @Test
  void aMissingFieldIsAllowed() {
    Update update = mapper().readValue("{\"email\":\"a@example.test\"}", Update.class);
    assertEquals("a@example.test", update.email());
    assertNull(update.roleId());
    assertNull(mapper().readValue("{}", Update.class).email());
  }

  @Test
  void nullAndWrongTypesAreRefused() {
    for (String body :
        new String[] {
          "{\"email\":null}",
          "{\"roleId\":null}",
          "{\"email\":1}",
          "{\"roleId\":\"x\"}",
          "{\"x\":1}"
        })
      assertThrows(
          DatabindException.class, () -> mapper().readValue(body, Update.class), () -> body);
  }
}
