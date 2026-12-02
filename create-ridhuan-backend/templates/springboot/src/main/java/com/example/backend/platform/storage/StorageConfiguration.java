package com.example.backend.platform.storage;

import com.example.backend.config.Settings;
// @feature:otel:start
import com.example.backend.platform.observability.Telemetry;
// @feature:otel:end
import org.springframework.context.annotation.*;

@Configuration
public class StorageConfiguration {
  @Bean
  ObjectStorage objectStorage(
      Settings settings
          // @feature:otel:start
          ,
      Telemetry telemetry
      // @feature:otel:end
      ) throws java.io.IOException {
    ObjectStorage delegate =
        settings.storage() == Settings.Storage.s3
            ? new S3Storage(settings)
            : new LocalStorage(settings);
    // @feature:otel:start
    delegate = new ObservedStorage(delegate, telemetry);
    // @feature:otel:end
    return delegate;
  }
}
