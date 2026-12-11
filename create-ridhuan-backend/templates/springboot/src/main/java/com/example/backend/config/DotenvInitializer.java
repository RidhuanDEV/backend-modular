package com.example.backend.config;

import java.util.HashMap;
import java.util.Map;
import org.springframework.boot.context.event.ApplicationEnvironmentPreparedEvent;
import org.springframework.boot.support.EnvironmentPostProcessorApplicationListener;
import org.springframework.context.ApplicationListener;
import org.springframework.core.Ordered;
import org.springframework.core.env.MapPropertySource;

public final class DotenvInitializer
    implements ApplicationListener<ApplicationEnvironmentPreparedEvent>, Ordered {
  @Override
  public int getOrder() {
    return EnvironmentPostProcessorApplicationListener.DEFAULT_ORDER - 1;
  }

  @Override
  public void onApplicationEvent(ApplicationEnvironmentPreparedEvent event) {
    Map<String, Object> values = new HashMap<>();
    // Missing file is allowed; malformed syntax must fail.
    LocalEnvironment.load(java.nio.file.Path.of(".")).forEach(values::put);
    var sources = event.getEnvironment().getPropertySources();
    if (sources.contains("systemEnvironment"))
      sources.addAfter("systemEnvironment", new MapPropertySource("localDotenv", values));
    else sources.addFirst(new MapPropertySource("localDotenv", values));
  }
}
