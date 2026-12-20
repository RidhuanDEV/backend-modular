package com.example.backend.platform.endpoint;

import com.example.backend.platform.http.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import java.util.HashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.method.HandlerMethod;

/**
 * Spring ignores query parameters that no handler declares, and reads an empty value as a missing
 * one. Both hide client mistakes, so a GET request with either is refused.
 */
final class QueryParameters {
  private QueryParameters() {}

  static void check(HttpServletRequest request, HandlerMethod method) {
    if (!request.getMethod().equals("GET") || request.getParameterMap().isEmpty()) return;
    if (!request.getRequestURI().startsWith("/api/")) return;
    Map<String, Class<?>> declared = new HashMap<>();
    for (var parameter : method.getMethod().getParameters())
      if (parameter.isAnnotationPresent(RequestParam.class))
        declared.put(parameter.getName(), parameter.getType());
    for (var entry : request.getParameterMap().entrySet()) {
      Class<?> type = declared.get(entry.getKey());
      if (type == null) throw new ApiException(400, "Unknown query parameter");
      if (entry.getValue().length != 1 || (type != String.class && entry.getValue()[0].isBlank()))
        throw new ApiException(400, "Invalid query parameter");
    }
  }
}
