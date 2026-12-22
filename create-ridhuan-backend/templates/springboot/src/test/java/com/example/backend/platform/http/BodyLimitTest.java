package com.example.backend.platform.http;

import static org.junit.jupiter.api.Assertions.*;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

class BodyLimitTest {
  @RestController
  static class Echo {
    @PostMapping("/fixture")
    int size(@RequestBody Map<String, String> body) {
      return body.size();
    }
  }

  private static MockHttpServletResponse send(int characters, boolean sizeKnown) throws Exception {
    return MockMvcBuilders.standaloneSetup(new Echo())
        .setControllerAdvice(new BodyLimit(), new ErrorAdvice())
        .build()
        .perform(
            MockMvcRequestBuilders.post("/fixture")
                .contentType("application/json")
                .content("{\"value\":\"" + "x".repeat(characters) + "\"}")
                .with(request -> sizeKnown ? request : withoutLength(request)))
        .andReturn()
        .getResponse();
  }

  private static MockHttpServletRequest withoutLength(MockHttpServletRequest original) {
    var request =
        new MockHttpServletRequest(original.getMethod(), original.getRequestURI()) {
          @Override
          public long getContentLengthLong() {
            return -1;
          }

          @Override
          public int getContentLength() {
            return -1;
          }
        };
    request.setContentType(original.getContentType());
    request.setContent(original.getContentAsByteArray());
    request.setPathInfo(original.getPathInfo());
    return request;
  }

  @Test
  void bodiesOverTheLimitAreRefusedWithAndWithoutAnAnnouncedSize() throws Exception {
    for (boolean sizeKnown : new boolean[] {true, false}) {
      assertEquals(200, send(1000, sizeKnown).getStatus());
      var refused = send(BodyLimit.MAX_BYTES, sizeKnown);
      assertEquals(413, refused.getStatus());
      assertTrue(refused.getContentAsString().contains("Request body too large"));
    }
  }
}
