FROM mcr.microsoft.com/dotnet/sdk:10.0.405@sha256:aff8e56307cc2389d1b07d60a2d9512402361d445be6e24630e1edf89ae50bcd AS build
WORKDIR /source
COPY . .
RUN dotnet restore --locked-mode
RUN dotnet publish src/ModularBackend.Api -c Release --no-restore -o /out/api
RUN dotnet publish tools/ModularBackend.Migrator -c Release --no-restore -o /out/migrator
# @feature:auth:start
RUN dotnet publish tools/ModularBackend.Seeder -c Release --no-restore -o /out/seeder
# @feature:auth:end
# @feature:email-worker:start
RUN dotnet publish tools/ModularBackend.Worker -c Release --no-restore -o /out/worker
# @feature:email-worker:end
# @feature:uploads:start
RUN dotnet publish tools/ModularBackend.UploadCleanup -c Release --no-restore -o /out/cleanup
# @feature:uploads:end

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16@sha256:e4f02c02f087efd118ac2d279306df7ef2c686945dd9e42e53a5666564830cd7 AS runtime
WORKDIR /app
COPY --from=build /out /app
USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
# @feature:uploads:start
RUN mkdir /app/uploads && chown app:app /app/uploads
# @feature:uploads:end
USER app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "/app/api/ModularBackend.Api.dll"]
