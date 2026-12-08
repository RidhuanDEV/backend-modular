import { createConnection } from "mysql2/promise";

export function createFixtureMySqlConnection(options) {
  // CI fixtures listen only on the runner's loopback interface.
  return createConnection({
    ...options,
    host: "127.0.0.1",
    allowPublicKeyRetrieval: true,
  });
}
