# Kontrol backend dan bukti regresi V2

Tahap 16 · 14 Desember 2026 · Delapan repo sumber

Dokumen ini memetakan kontrol yang diperiksa di kode dan skenario yang tersedia dalam tes. Status eksekusi suite native dalam peninjauan ini adalah **NOT_RUN**. Untuk hasil runtime kandidat, cocokkan arsip dan laporan tiap profil menurut [matriks kualitas](QUALITY-MATRIX.md). Hasil profil minimal tidak membuktikan perilaku fitur yang dipangkas.

## Cara membaca bukti

- Periksa peran pengguna biasa, pemilik sumber daya, pengelola terbatas dan administrator secara terpisah. Bedakan kegagalan autentikasi dari penolakan izin. Beberapa endpoint sengaja mengembalikan 404 untuk objek yang tidak boleh terlihat.
- Pisahkan validasi isi unggahan, batas direktori penyimpanan, dan izin baca metadata. Masing-masing menguji keputusan yang berbeda.
- Periksa kedua riwayat migrasi. Database kosong, migrasi kedua tanpa perubahan, dan peningkatan database berisi data lama memerlukan bukti tersendiri.
- Gunakan konfigurasi produksi sintetis dalam lingkungan terisolasi. Simpan hasil validasi dan nama pengaturan saja. Hindari kredensial, isi cookie, data pengguna dan isi berkas dalam laporan.

## Peta regresi per repo

### Express TypeScript

- **Sesi dan izin.** [Rotasi sesi](../modular-express-typescript-starter-postgre/tests/session.integration.mjs) memeriksa batas umur absolut. [Tes hak pengelola](../modular-express-typescript-starter-postgre/tests/privilege.integration.mjs) memeriksa pembatasan pemberian izin. Implementasi pembatasan ada di [privilege.ts](../modular-express-typescript-starter-postgre/src/core/auth/privilege.ts).
- **Unggahan dan produksi.** [Tes penyimpanan](../modular-express-typescript-starter-postgre/tests/storage.test.mjs) memeriksa batas jalur lokal. [Tes CORS](../modular-express-typescript-starter-postgre/tests/health-cors.test.mjs) memeriksa penolakan konfigurasi origin produksi yang kosong atau tidak sah. [Konfigurasi sesi](../modular-express-typescript-starter-postgre/tests/hardening-config.test.mjs) mencakup masa berlaku cookie.
- **Migrasi.** [Tes native](../modular-express-typescript-starter-postgre/scripts/test-migrations.mjs) memeriksa identitas migrasi PostgreSQL dan preservasi data lama. Simpan bukti MySQL terpisah untuk riwayat di `prisma/mysql/migrations`.

### NestJS

- **Sesi dan izin.** [Implementasi sesi](../nestjs/src/modules/auth/auth.service.ts) dan [aturan hak pengelola](../nestjs/src/common/auth/privilege.ts) menjadi titik telaah. [Suite template](../nestjs/src/test/template.test.ts) memeriksa token yang tidak diberikan dan validasi batas umur refresh.
- **Unggahan dan produksi.** Suite yang sama memeriksa penolakan metadata dari cache setelah pencabutan peran admin dan normalisasi nama berkas. [Validasi environment](../nestjs/src/config/env.validation.ts) membatasi origin dan mewajibkan secret produksi.
- **Migrasi.** [Workflow native](../nestjs/.github/workflows/ci.yml) memuat migrasi awal dan skenario upgrade PostgreSQL. Periksa juga riwayat MySQL di `prisma/mysql/migrations`. [Tes upgrade aplikasi Node](../create-ridhuan-backend/scripts/verify-hardening-upgrade.mjs) mencakup keluarga sesi dan urutan notifikasi.

### Go

- **Sesi dan izin.** [Tes integrasi hak akses](../modular-golang/internal/httpapi/privilege_integration_test.go) mencakup izin yang tidak dimiliki pengelola, administrator terakhir, kepemilikan berkas dan transport cookie.
- **Unggahan dan produksi.** [Tes operasi](../modular-golang/internal/httpapi/operations_integration_test.go) memeriksa tanda pengenal isi, ukuran dan berkas hilang. [Tes penyimpanan](../modular-golang/internal/storage/symlink_test.go) memeriksa symlink. [Tes konfigurasi](../modular-golang/internal/config/config_test.go) mencakup CORS produksi dan masa berlaku sesi.
- **Migrasi.** [Tes PostgreSQL](../modular-golang/internal/db/migration_test.go) dan [tes MySQL](../modular-golang/internal/db/mysql_integration_test.go) memeriksa upgrade. Laporkan tes MySQL yang dilewati akibat database uji tidak tersedia sebagai NOT_RUN.

### ASP.NET Core

- **Sesi dan izin.** [RuntimeTests](../modular-NET/tests/ModularBackend.IntegrationTests/RuntimeTests.cs) mencakup batas rotasi, cookie tanpa token dalam JSON, administrator terakhir, pemberian izin dan kepemilikan berkas.
- **Unggahan dan produksi.** [SecurityTests](../modular-NET/tests/ModularBackend.UnitTests/SecurityTests.cs) memeriksa ketidaksesuaian tipe konten. [HttpContractTests](../modular-NET/tests/ModularBackend.ContractTests/HttpContractTests.cs) memeriksa penolakan secret pengganti dan kebijakan CORS. [Program.cs](../modular-NET/src/ModularBackend.Api/Program.cs) memuat validasi startup.
- **Migrasi.** [Migrator](../modular-NET/tools/ModularBackend.Migrator/Program.cs) menjalankan pembaruan skema. Skenario `UpgradePreservesExistingDataAndSeedNeverResetsPassword` di RuntimeTests memeriksa data lama dan pengulangan seed.

### FastAPI

- **Sesi dan izin.** [Tes database](../modular-fastapi/tests/integration/test_database.py) mencakup batas umur absolut, transport cookie, perubahan izin, administrator terakhir dan kepemilikan.
- **Unggahan dan produksi.** Tes database memeriksa akses anggota lain terhadap metadata berkas. [Tes kontrak](../modular-fastapi/tests/unit/test_contract.py) memeriksa tujuan token akses dan pengaturan produksi. [Settings](../modular-fastapi/src/app/core/settings.py) memvalidasi origin serta cookie Secure.
- **Migrasi.** [Workflow native](../modular-fastapi/.github/workflows/ci.yml) menjalankan revisi awal, [menulis fixture dan memeriksa kembali](../modular-fastapi/scripts/upgrade-fixture.py) setelah migrasi. Alembic memiliki direktori versi terpisah per provider.

### Spring Boot

- **Sesi dan izin.** [CoreTest](../modular-springboot/src/test/java/com/example/backend/CoreTest.java) memeriksa cookie, header wajib dan nama peran sistem. [SystemsTest](../modular-springboot/src/test/java/com/example/backend/SystemsTest.java) mencakup sesi, administrator terakhir dan kepemilikan.
- **Unggahan dan produksi.** SystemsTest membedakan objek yang masih direferensikan dari objek yatim. CoreTest memeriksa batas penyimpanan lokal dan konfigurasi produksi di [Settings](../modular-springboot/src/main/java/com/example/backend/config/Settings.java).
- **Migrasi.** [SchemaTest](../modular-springboot/src/test/java/com/example/backend/SchemaTest.java) menguji upgrade Flyway dengan data lama dan memastikan migrasi berikutnya tidak menerapkan perubahan tambahan. Periksa hasil masing-masing provider.

### Laravel

- **Sesi dan izin.** [ContractsTest](../modular-laravel/tests/Integration/ContractsTest.php) mencakup pengguna nonaktif, pemberian izin, administrator terakhir dan transport cookie. [ProcessTest](../modular-laravel/tests/Integration/ProcessTest.php) memeriksa rotasi serentak dan penggunaan ulang token.
- **Unggahan dan produksi.** ContractsTest memeriksa unggah, unduh dan daftar tipe yang diterima. [BoundaryTest](../modular-laravel/tests/Unit/BoundaryTest.php) memeriksa pengaturan CORS dan cookie di produksi. Validasi terpusat di [Settings](../modular-laravel/app/Support/Config/Settings.php).
- **Migrasi.** [InfrastructureTest](../modular-laravel/tests/Integration/InfrastructureTest.php) memeriksa preservasi kedaluwarsa dan pengisian nomor urut saat upgrade. Bedakan hasil ini dari inisialisasi kosong di [DatabaseCase](../modular-laravel/tests/Integration/DatabaseCase.php).

### Rust

- **Sesi dan izin.** [modules.py](../modular-rust/scripts/modules.py) memeriksa perubahan izin langsung, pencabutan izin, rotasi token, penggunaan ulang dan logout. [roles.rs](../modular-rust/src/roles.rs) memeriksa izin pengguna aktif pada database.
- **Unggahan dan produksi.** Skrip modul mencakup unggahan tanpa autentikasi, PNG terpotong dan unggahan valid. [files.rs](../modular-rust/src/files.rs) mengelola penyimpanan. [modules.rs](../modular-rust/src/modules.rs) memvalidasi secret JWT dan [identity.rs](../modular-rust/src/identity.rs) memeriksa kata sandi seed. Skrip modul menetapkan `APP_ENV=test`. Pisahkan bukti penolakan konfigurasi produksi dari hasil skrip tersebut.
- **Migrasi.** [smoke.py](../modular-rust/scripts/smoke.py) memeriksa penolakan provider yang tidak cocok lalu menjalankan migrasi dua kali. Uji upgrade dari database rilis sebelumnya yang telah berisi data tetap memerlukan bukti tersendiri.

## Bukti yang diperlukan pada tahap 19

1. Simpan hasil per repo, commit, provider dan profil. Tandai tes yang tidak didukung kombinasi fitur sebagai NOT_APPLICABLE, dan tes yang tidak dijalankan sebagai NOT_RUN.
2. Pasangkan hasil kedua provider dengan tes native kontrol di atas. Lampirkan bukti upgrade berisi data dan penolakan konfigurasi produksi secara eksplisit, terutama untuk Rust.
3. Cocokkan bukti dengan checksum kandidat dan status penghentian layanan. Laporkan audit dependensi terpisah berdasarkan lockfile aktual. Peninjauan ini tidak menilai kerentanan paket terkini, layanan produksi, atau kepatuhan formal.

## Pemeriksaan tambahan V2

Pemeriksa sumber membandingkan migrasi dengan riwayat Git tiap repo. Skrip modul Rust menguji penolakan JWT placeholder pada profil autentikasi produksi dan memastikan nilainya tidak masuk stderr. Periksa [hasil audit paket](DEPENDENCY-REVIEW-V2.md) secara terpisah.
