package com.example.backend.operations;

import java.io.Closeable;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.util.*;

final class ModuleFiles {
  private final Path root;
  private final MoveFile moveFile;

  ModuleFiles(Path root) {
    this(
        root,
        (from, to) ->
            Files.move(
                from, to, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING));
  }

  ModuleFiles(Path root, MoveFile moveFile) {
    this.root = root;
    this.moveFile = moveFile;
  }

  @FunctionalInterface
  interface MoveFile {
    void move(Path from, Path to) throws IOException;
  }

  record Replacement(Path path, String original, String updated) {
    Replacement reverse() {
      return new Replacement(path, updated, original);
    }
  }

  private record Created(Path path, BasicFileAttributes attributes) {
    void remove() throws IOException {
      var current =
          Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
      var key = attributes.fileKey();
      if (current.isSymbolicLink()
          || current.isDirectory() != attributes.isDirectory()
          || !current.creationTime().equals(attributes.creationTime())
          || (key != null && !key.equals(current.fileKey()))) {
        throw new IOException("Generated path changed during rollback: " + path);
      }
      Files.delete(path);
    }
  }

  Closeable lock() throws IOException {
    Path path = Files.createDirectory(root.resolve(".backend-module.lock"));
    var created = owned(path);
    return created::remove;
  }

  static void createPrivate(Path path, String content) throws IOException {
    FileAttribute<?>[] attributes =
        Files.getFileStore(Objects.requireNonNull(path.toAbsolutePath().getParent()))
                .supportsFileAttributeView(PosixFileAttributeView.class)
            ? new FileAttribute<?>[] {
              PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))
            }
            : new FileAttribute<?>[0];
    var created = new ArrayList<Created>();
    try {
      create(path, content, created, attributes);
    } catch (IOException | RuntimeException failure) {
      rollbackCreated(created, failure);
      throw failure;
    }
  }

  Path checked(Path path) throws IOException {
    if (!path.startsWith(root) || !path.equals(path.normalize()) || path.equals(root)) {
      throw new IOException("Generated path is outside the project: " + path);
    }
    Path current = path;
    while (!current.equals(root)) {
      if (Files.exists(current, LinkOption.NOFOLLOW_LINKS)
          && (Files.isSymbolicLink(current) || !current.equals(current.toRealPath()))) {
        throw new IOException("Generated path is redirected: " + current);
      }
      current = Objects.requireNonNull(current.getParent());
    }
    return path;
  }

  String read(Path path) throws IOException {
    if (!Files.isRegularFile(checked(path), LinkOption.NOFOLLOW_LINKS)) {
      throw new IOException("Missing or invalid generator input: " + path);
    }
    return Files.readString(path);
  }

  void commit(Map<Path, String> additions, List<Replacement> replacements) throws IOException {
    for (Path path : additions.keySet()) {
      if (Files.exists(checked(path), LinkOption.NOFOLLOW_LINKS)) {
        throw new FileAlreadyExistsException(path.toString());
      }
    }
    for (var replacement : replacements) {
      requireOriginal(replacement);
    }
    var created = new ArrayList<Created>();
    var updated = new ArrayList<Replacement>();
    try {
      for (var addition : additions.entrySet()) {
        var path = checked(addition.getKey());
        createParents(Objects.requireNonNull(path.getParent()), created);
        create(path, addition.getValue(), created);
      }
      for (var replacement : replacements) {
        replace(replacement);
        updated.add(replacement);
      }
    } catch (IOException | RuntimeException failure) {
      for (var replacement : updated.reversed()) {
        try {
          replace(replacement.reverse());
        } catch (IOException | RuntimeException rollbackFailure) {
          failure.addSuppressed(rollbackFailure);
        }
      }
      rollbackCreated(created, failure);
      throw failure;
    }
  }

  private void createParents(Path parent, List<Created> created) throws IOException {
    if (Files.isDirectory(parent, LinkOption.NOFOLLOW_LINKS)) {
      return;
    }
    createParents(Objects.requireNonNull(parent.getParent()), created);
    Files.createDirectory(parent);
    created.add(owned(parent));
  }

  private static void create(
      Path path, String content, List<Created> created, FileAttribute<?>... attributes)
      throws IOException {
    try (var channel =
        Files.newByteChannel(
            path, Set.of(StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE), attributes)) {
      created.add(owned(path));
      var bytes = ByteBuffer.wrap(content.getBytes(StandardCharsets.UTF_8));
      while (bytes.hasRemaining()) {
        channel.write(bytes);
      }
    }
  }

  private void requireOriginal(Replacement replacement) throws IOException {
    if (!read(replacement.path()).equals(replacement.original())) {
      throw new IOException("Generator input changed: " + replacement.path());
    }
  }

  private void replace(Replacement replacement) throws IOException {
    requireOriginal(replacement);
    Path path = replacement.path();
    Path temporary =
        Files.createTempFile(Objects.requireNonNull(path.getParent()), ".backend-module-", ".tmp");
    try (Closeable cleanup = () -> Files.deleteIfExists(temporary)) {
      Files.copy(
          path, temporary, StandardCopyOption.COPY_ATTRIBUTES, StandardCopyOption.REPLACE_EXISTING);
      Files.writeString(temporary, replacement.updated());
      requireOriginal(replacement);
      moveFile.move(temporary, path);
    }
  }

  private static Created owned(Path path) throws IOException {
    return new Created(
        path, Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS));
  }

  private static void rollbackCreated(List<Created> created, Throwable failure) {
    for (var file : created.reversed()) {
      try {
        file.remove();
      } catch (IOException | RuntimeException rollbackFailure) {
        failure.addSuppressed(rollbackFailure);
      }
    }
  }
}
