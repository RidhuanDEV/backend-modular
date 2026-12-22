package com.example.backend.platform.http;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

class ErrorAdviceTest {
  @RestController
  static class Failing {
    @GetMapping("/fixture/{kind}")
    void fail(@PathVariable String kind) {
      throw switch (kind) {
        case "unauthorized" -> new ApiException(401, "Unauthorized");
        case "outage" -> new CannotCreateTransactionException("private host refused");
        default -> new IllegalArgumentException("private server bug");
      };
    }
  }

  private static MockHttpServletResponse call(String kind) throws Exception {
    return MockMvcBuilders.standaloneSetup(new Failing())
        .setControllerAdvice(new ErrorAdvice())
        .addFilters(new RequestIdFilter())
        .build()
        .perform(
            org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                "/fixture/" + kind))
        .andReturn()
        .getResponse();
  }

  @Test
  void serverBugsAreNotReportedAsClientMistakes() throws Exception {
    var response = call("bug");
    assertEquals(500, response.getStatus());
    assertFalse(response.getContentAsString().contains("private"));
    assertNotNull(response.getHeader("X-Request-ID"));
  }

  @Test
  void aDatabaseOutageIsUnavailable() throws Exception {
    var response = call("outage");
    assertEquals(503, response.getStatus());
    assertFalse(response.getContentAsString().contains("private"));
  }

  @Test
  void unauthorizedResponsesCarryAChallenge() throws Exception {
    assertEquals("Bearer", call("unauthorized").getHeader("WWW-Authenticate"));
  }

  @Test
  void requestIdKeepsSafeValuesAndReplacesUnsafeOnes() throws Exception {
    for (var entry :
        java.util.Map.of("client-id_1", true, "bad id\n", false, "x".repeat(65), false)
            .entrySet()) {
      var request = new MockHttpServletRequest();
      request.addHeader("X-Request-ID", entry.getKey());
      var response = new MockHttpServletResponse();
      new RequestIdFilter()
          .doFilter(
              request,
              response,
              (r, s) -> assertEquals(response.getHeader("X-Request-ID"), MDC.get("requestId")));
      assertEquals(entry.getValue(), entry.getKey().equals(response.getHeader("X-Request-ID")));
      assertNull(MDC.get("requestId"));
    }
  }
}
