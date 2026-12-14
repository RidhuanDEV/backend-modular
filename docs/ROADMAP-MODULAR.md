# Rencana pengembangan Backend Modular

Usulan 12 Desember 2026 · Acuan CLI 1.8.7 · [Arsitektur saat ini](ARCHITECTURE.md)

## Tujuan dan batas perubahan

Pengembang baru harus bisa menambahkan satu modul dari proyek hasil npm tanpa membuka repo induk. Maintainer harus bisa menambah framework lewat satu entri katalog dan satu adapter yang diuji. Pertahankan perintah lama, pilihan database dan struktur khas setiap framework. Semua perintah dan struktur baru di bawah masih berupa usulan.

Tujuh repo sumber sudah menyertakan `AGENTS.md` dan `CLAUDE.md`. Rust belum terdaftar dalam submodule atau CLI. Jadikan Laravel contoh pertama untuk alur kerja lintas bahasa, lalu gunakan Rust untuk menguji kemudahan penambahan framework baru.

## Urutan pekerjaan

| Tahap | Hasil yang diserahkan | Syarat lanjut |
|---|---|---|
| 1. Kontrak CLI | Katalog framework bertipe, validasi manifest, matriks CI dari katalog, perbandingan hasil lama dan baru | Pilihan CLI dan identitas proyek tetap kompatibel. Semua 52 kasus lama tercakup. |
| 2. Panduan dan modul contoh | Panduan Laravel, lalu Express dan Go sebagai pembanding. Satu contoh `PaymentHistory` untuk nama majemuk, izin, migrasi, OpenAPI dan tes. | Pengembang bisa mengikuti panduan dari paket npm yang bersih. Tes pembuatan ulang tidak menimpa perubahan lokal. |
| 3. Paritas tujuh repo | Terapkan panduan pada empat repo lainnya. Sediakan perintah generator atau prosedur native yang diuji. | Semua panduan cocok dengan fitur aktif dan kedua provider. Tidak ada rute tanpa kebijakan akses. |
| 4. Rust eksperimental | Repo terpisah, adapter CLI, dua provider, panduan dan pemeriksaan yang sama | CLI menolak fitur yang belum didukung sebelum menulis berkas. Promosi ke stabil setelah seluruh kontrak lulus. |
| 5. Opsi deployment | Pisahkan proses worker terlebih dahulu. Uji ekstraksi satu layanan hanya jika ada kebutuhan nyata. | Bukti manfaat, pemilik operasional, SLO, pemulihan dan uji kegagalan tercatat dalam keputusan arsitektur. |

## Tahap 9 · Perencanaan modul dari proyek hasil CLI

Jalankan `create-ridhuan-backend module add PaymentHistory --dry-run` di root proyek. CLI memakai metadata versi 1 dari `backend-template.json`, tanpa mengharuskan konfigurasi tahap 7 atau membaca `.env`. Periksa nama, provider, fitur, lokasi sumber dan perintah yang diusulkan. Tanpa `--dry-run`, CLI menulis panduan `docs/module-PaymentHistory.md` sekali dengan proteksi terhadap penimpaan.

| Backend | Langkah berikutnya pada proyek lengkap |
|---|---|
| Laravel | Tinjau policy dan registry setelah menjalankan `php artisan make:backend-module PaymentHistory`. |
| Express | Tinjau izin dan route yang ditambahkan oleh `npm run make:crud -- payment-history`. |
| NestJS | Build dahulu, lalu periksa bentuk jamak untuk `npm run generate:feature -- payment-histories`. |
| FastAPI | Tinjau router dan model dari `uv run --locked backend generate-module payment_history`. |
| Spring Boot | Paketkan aplikasi dan jalankan generator offline sesuai panduan. |
| Go | Ikuti prosedur SQLC dua provider dan periksa adapter MySQL. |
| ASP.NET Core | Tambahkan kontrak Domain dan Application, lalu uji filter pemilik di EF Core. |
| Rust eksperimental | Buat modul privat dan uji query SQLx dengan kedua provider. |

Gunakan `--native --dry-run` untuk meninjau perintah pada proyek lengkap. Pilih `--native` hanya di checkout terisolasi yang dipercaya, setelah dependensi terpasang dan server berhenti. Opsi ini menjalankan kode proyek. Jika gagal, periksa perubahan parsial sebelum mengulang. Generator CRUD dapat mengubah registry atau memasang handler. CLI tidak memanggil skrip proyek, mengubah izin, memasang route, atau menjalankan migrasi saat menyiapkan panduan. Untuk proyek dengan fitur terbatas, gunakan proyek lengkap terpisah sebelum mencoba contoh privat.

Uji regresi `create-ridhuan-backend/scripts/verify-modules.mjs` menggunakan paket hasil instalasi. Periksa juga nama lama proyek `module`, konflik nama lintas OS, metadata rusak, symlink serta preservasi suntingan pengguna. Matriks runtime sekarang mencakup 52 kasus tujuh framework stabil dan 10 kasus Rust.

## Tahap 10 · Verifikasi kandidat rilis

Sebelum publikasi, cocokkan delapan sumber paket dengan gitlink, URL di `.gitmodules` dan checksum manifest pada commit yang diuji. Job package menyimpan checksum bukti dan nama artefak dari percobaan yang benar. Job publish memeriksa ulang bukti, arsip dan posisi `main` setelah persetujuan environment. Jika salah satu berubah, hentikan publikasi dan uji kandidat baru.

Bukti scaffold mencakup 52 profil stabil dan 10 profil Rust eksperimental. Hasil runtime karantina diperiksa terpisah dengan prosedur di [matriks kualitas](QUALITY-MATRIX.md). Dukungan Rust tetap opt-in. Perubahan ini tidak menerbitkan versi baru atau mengubah antarmuka CLI pengguna.

## Tahap 11 · Verifikasi setelah publikasi

Job `verify-published` berjalan setelah publikasi berhasil. Job ini hanya memperoleh izin baca dan menggunakan versi persis dari commit rilis. Verifikasi mencakup tag npm, SHA-512 arsip, tanda tangan registry, provenance SLSA, workflow dan percobaan yang menerbitkan, delapan sumber template serta inventaris berkas. Hasilnya tersimpan di `published-evidence.json`.

Jika verifikasi gagal setelah publikasi, paket bisa sudah tersedia bagi pengguna. Periksa penyebabnya dan ulang hanya job verifikasi. Lihat [prosedur verifikasi dan penanganan kegagalan](QUALITY-MATRIX.md#post-publication-verification).

## Tahap 12 · Pencocokan bukti rilis

Gunakan [laporan verifikasi](QUALITY-MATRIX.md#release-evidence-summary) untuk memeriksa satu arsip dari pembuatan proyek hingga publikasi. Perintah lama tetap menghasilkan Markdown untuk 52 kasus stabil. Tambahkan `--rust` untuk 62 kasus dan `--json` untuk menyimpan ringkasan beserta checksum setiap laporan. Percobaan terakhir harus lulus sendiri. Hasil dari percobaan sebelumnya tetap terlihat.

Sesudah rilis, cocokkan bukti npm dengan commit, delapan sumber, inventaris template, run dan percobaan publikasi. Nomor versi yang sama belum membuktikan isi paket sama. Tanpa bukti publikasi, kolom `publication` tetap `null`. Perintah ini hanya membaca bukti dan tidak memicu workflow.

## Tahap 13 · Pemeriksaan lingkungan sebelum pengujian

Jalankan [pemeriksaan toolchain](QUALITY-MATRIX.md#linux-runtime-preflight) sebelum membuat database atau menjalankan matriks di karantina Linux. Jalur `stable` memeriksa tujuh backend dan jalur `rust` memeriksa toolchain eksperimental. Keduanya memeriksa npm dan alat untuk PostgreSQL, MySQL serta Redis.

Jika pemeriksaan gagal, simpan diagnosis dan perbaiki lingkungan sebelum mengulang. Keberhasilan pemeriksaan awal tidak menambah jumlah kasus runtime yang lulus. Perintah pengguna, template, format laporan lama dan cara menjalankan matriks tetap berlaku.

## Tahap 14 · Diagnosis waktu startup dan permintaan

Gunakan [diagnostik runtime](QUALITY-MATRIX.md#runtime-diagnostics) untuk membedakan proses yang berhenti, port yang belum menerima koneksi, respons HTTP gagal, dan timeout setelah aplikasi siap. Pertahankan batas waktu pengujian. Catat waktu skrip Rust secara terpisah karena skrip tersebut mengelola sendiri siklus hidup aplikasi.

Opsi `--timings` pada verifier bukti memerlukan catatan lengkap untuk percobaan stabil terakhir dan laporan Rust bila disertakan. Perintah lama tetap menerima bukti tanpa durasi. Gunakan data waktu untuk menyelidiki kegagalan sebelum mengubah timeout. Satu pengamatan saat server sibuk belum cukup untuk menyimpulkan penyebab.

## Repo induk dan CLI

Saat ini pengetahuan tentang framework tersebar di `src/types.ts`, `src/templates.ts`, `src/scaffold/`, `scripts/prepare-templates.mjs` dan matriks GitHub Actions di repo induk. Path CLI di bagian ini relatif terhadap `create-ridhuan-backend/`.

1. Tambahkan katalog internal berisi ID, label, path sumber, provider, profil yang didukung, adapter, serta jalur panduan. Turunkan tipe ID, daftar prompt, daftar snapshot dan matriks CI dari katalog. Selama transisi jalankan pembanding terhadap daftar lama. Gagalkan CI untuk ID ganda, path keluar repo, adapter hilang atau matriks kosong.
2. Pertahankan `template-features.json` sebagai sumber fitur tiap repo dan `template-manifest.json` sebagai bukti snapshot. Validasi versi skema, dependensi siklik, berkas hilang, konflik kepemilikan, env dan migrasi per provider. Manifest hanya data. Adapter dan perintah yang dapat dijalankan harus terdaftar dalam kode yang ditinjau.
3. Pisahkan tahap validasi input, rencana perubahan, penyalinan, penyesuaian identitas, pemilihan fitur, validasi hasil dan instalasi. Usulkan `--dry-run` yang menampilkan path dan konflik tanpa rahasia. Tolak tujuan melalui symlink atau berkas yang sudah ada. Simpan pilihan dan versi di metadata proyek untuk diagnosis.
4. Tambahkan perintah usulan `module add PaymentHistory --dry-run`. Delegasikan ke generator native bila tersedia. Sajikan panduan yang benar bila generator belum ada. Jangan membuat CRUD yang langsung terbuka untuk publik atau menjalankan migrasi otomatis.
5. Untuk perubahan framework, uji repo pemilik dahulu, pin commit, jalankan `npm --prefix create-ridhuan-backend run prepare:templates` di checkout CI terisolasi, lalu verifikasi diff dan checksum. Uji tarball melalui instalasi terpisah. Tolak publikasi jika SHA main, checksum tarball, atau daftar sumber berubah.

## Backlog per repo

| Repo sumber | Titik masuk saat ini | Pekerjaan pertama dan bukti penerimaan |
|---|---|---|
| [Laravel](../modular-laravel/AGENTS.md) | `php artisan make:backend-module PaymentHistory`, `app/Modules/`, `EndpointRegistry` | Jadikan contoh lengkap. Sertakan Request, Service, Resource, Policy, migrasi dan izin. Uji `backend:verify-contract`, ekspor OpenAPI, akses tanpa izin, validasi Composer dan lint semua PHP setelah pemilihan fitur. Tambahkan kombinasi RBAC dengan dan tanpa audit. |
| [Express](../modular-express-typescript-starter-postgre/AGENTS.md) | `npm run make:crud product`, `endpointRegistry`, `mountEndpoint` | Petakan schema, service, repository, response mapper dan `projectFields`. Uji bahwa setiap operasi terdaftar sekali. Simpan diagnostik per proses tes Windows untuk menelusuri kegagalan intermiten `time-docs-audit.test.mjs`. |
| [NestJS](../nestjs/AGENTS.md) | `npm run build`, lalu `npm run generate:feature -- invoices` | Batasi ekspor module pada provider publik. Gunakan `EndpointPolicyService` dan DTO pagination yang ada. Uji pendaftaran provider, dependency cycle, akses 401/403 dan upgrade migrasi. |
| [Go](../modular-golang/docs/module-guide.md) | `internal/<feature>/service.go`, `internal/httpapi/registration.go` | Ubah langkah guide menjadi contoh yang bisa dikompilasi. Letakkan interface di sisi pemakai. Verifikasi query sqlc dan migrasi Goose di kedua provider, pembatalan context, dan tidak ada import siklik. |
| [ASP.NET Core](../modular-NET/docs/ADDING-MODULES.md) | Domain, Application, Infrastructure, Api dan `Abstractions.cs` | Tunjukkan satu use case async dengan CancellationToken dan dua adapter EF. Uji namespace kustom, kedua snapshot migrasi, kontrol kepemilikan dan arah referensi project. |
| [FastAPI](../modular-fastapi/AGENTS.md) | `uv run --locked backend generate-module products`, `src/app/modules/` | Contoh router, DTO Pydantic, service dan transaksi. Uji registry policy, migrasi Alembic, dependency override dan pengiriman outbox ke SMTP lokal. |
| [Spring Boot](../modular-springboot/AGENTS.md) | `java -jar target/app.jar --app.mode=generate-module --module.name=Invoice` | Uji package Java kustom dan konsistensi dua salinan kontrak endpoint. Verifikasi controller, service, transaksi, isolasi paket dan kedua riwayat migrasi. |
| Rust, calon repo | Belum ada pada 1.8.7 | Buat keputusan tertulis untuk framework HTTP, runtime async dan akses SQL. Bandingkan kandidat melalui satu vertical slice dengan PostgreSQL dan MySQL. Uji `cargo fmt --check`, Clippy, tes terkunci, health, graceful shutdown dan OpenAPI sebelum memasukkan adapter eksperimental. |

## Panduan yang ikut terpasang

Gunakan `README.md` untuk orientasi dan `GETTING-STARTED.md` untuk langkah menjalankan proyek hasil CLI. Pertahankan URL lama. Tambahkan indeks panduan yang mengarah ke dokumen native agar satu aturan tidak perlu dipelihara di banyak tempat.

| Bagian | Isi minimum |
|---|---|
| Mulai | Prasyarat, package manager dari lockfile, konfigurasi tanpa menimpa .env, cara menjalankan, health dan berhenti. |
| Peta kode | Pemilik setiap direktori, penamaan file, class, fungsi, DTO, contoh helper yang wajib dicari sebelum menambah utilitas. |
| Modul pertama | Input, output, aturan bisnis, izin, transaksi, migrasi, OpenAPI, tes positif dan negatif, cara membatalkan perubahan. |
| Operasi | Log dan trace tanpa rahasia, retry, idempotensi, migrasi kompatibel, pemulihan, diagnosis CI dan upgrade. |
| Asisten AI | `AGENTS.md#codebase-map` memuat lokasi nyata hasil generate. `CLAUDE.md` menautkan kontrak serta peta tersebut. Hapus daftar fitur statis yang dapat menjadi usang atau buat dari pilihan yang sama. |

Contoh latihan untuk pengembang baru. Tambahkan operasi baca riwayat pembayaran sintetis. Tulis aturan bahwa pemilik hanya boleh membaca catatannya sendiri. Tentukan DTO publik dan pagination dengan batas. Tambahkan migrasi untuk masing-masing database di repo sumber. Daftarkan policy dan endpoint, ekspor kontrak, lalu uji pengguna anonim, pengguna tanpa hak, pemilik, hasil kosong dan batas halaman. Pastikan tidak ada data pembayaran nyata atau rahasia di fixture. Jalankan ulang generator dan buktikan tidak ada file pengguna tertimpa.

## Pilihan arsitektur

| Mode usulan | Kapan dipilih | Kontrak yang harus diuji |
|---|---|---|
| Modular monolith, default | Satu tim, satu deployment, transaksi lintas operasi membutuhkan konsistensi langsung | Modul memiliki data sendiri dan facade publik. Larang siklus import serta akses langsung ke repository privat modul lain. |
| API dan worker terpisah | Pekerjaan latar perlu retry atau penskalaan terpisah | Satu transaksi menulis perubahan dan outbox. Worker mengambil lease, memproses secara idempoten, menangani duplikat dan menghentikan proses dengan tertib. |
| Microservice opsional | Batas data, tanggung jawab operasional atau kebutuhan rilis dan skala terpisah sudah terbukti | Kontrak API atau event berversi, identitas layanan, otorisasi penerima, batas waktu, retry terbatas, observabilitas, penyimpanan milik layanan dan prosedur rollback. |

Pisahkan pilihan deployment dari preset fitur. Mulai dengan notifikasi sebagai kandidat eksperimen, hindari perubahan autentikasi dan transaksi inti. Ukur antrean, latensi dan tingkat kegagalan terlebih dahulu. Jika worker terpisah sudah cukup, hentikan ekstraksi.

Jika ekstraksi diperlukan, rekam keputusan, pemilik, skema event dan jaminan konsistensi. Uji konsumen baru dengan pengiriman eksternal dimatikan. Bandingkan hasil, lalu alihkan satu pemroses aktif secara bertahap. Pertahankan ID idempotensi dan checkpoint. Saat gagal, hentikan konsumen baru, pulihkan posisi terakhir, lalu aktifkan kembali worker lama. Uji duplikat, urutan terbalik, layanan tidak tersedia dan pemulihan tanpa email ganda. Hindari dua penulis aktif untuk data yang sama.

## Matriks kualitas yang diusulkan

- **Per perubahan** — periksa skema, dependency graph, penamaan, path dan anchor panduan, format, lint, build, kontrak API, serta tes fitur yang berubah. Gunakan fixture untuk kombinasi berisiko seperti RBAC tanpa audit dan identitas proyek kustom.
- **Sebelum rilis** — uji semua preset resmi pada tujuh backend dan dua database, ditambah lima profil khusus per provider. Total saat ini 42 + 10 = 52 kasus unik. NestJS dan Go sudah menggunakan auth-rbac sebagai profil terbatas. Tambah kasus berdasarkan katalog saat dukungan bertambah.
- **Bukti** — publikasikan ringkasan per provider dan profil dengan SHA, checksum, hasil panduan, instalasi, build, migrasi, HTTP dan teardown. Riwayat retry tetap terlihat. Tes yang dilewati wajib dibedakan dari yang lulus.
- **Sesudah rilis** — pasang versi pasti dari npm, cocokkan provenance, signature, source commit dan hash template. Simpan laporan ringkas. Bersihkan hanya artefak run milik tugas setelah bukti diambil dan layanan berhenti.

Ukuran keberhasilan pilot adalah waktu menuju modul pertama yang lulus CI, jumlah titik konfigurasi yang disentuh saat menambah framework, jumlah tautan rusak setelah generate, dan kegagalan yang baru ditemukan sesudah publikasi. Catat baseline sebelum menetapkan target.

## Tahap 15–20 menuju V2

15. [Tinjauan arsitektur](ARCHITECTURE-REVIEW-V2.md) mencakup delapan repo, pemilik utilitas, kode mati dan peta panduan.
16. [Kontrol backend](CONTROLS-V2.md) dan [audit dependensi](DEPENDENCY-REVIEW-V2.md) memisahkan bukti sumber dari pengujian runtime.
17. [Kriteria Rust](RUST-PROMOTION.md) mensyaratkan bukti native tiga OS dan Compose sebelum promosi.
18. [Migrasi 1.8.8](MIGRATING-TO-V2.md), [changelog](../CHANGELOG.md) dan [panduan framework](FRAMEWORK-REGISTRY.md) mendokumentasikan adopsi.
19. Bekukan perubahan, verifikasi commit tiap submodul, sinkronkan snapshot bersih dan jalankan CI penuh setelah push. Ulangi 52 kasus stabil dan 10 kasus Rust terhadap arsip final.
20. Publikasikan hanya setelah verifikasi rilis dan persetujuan. Periksa ulang instalasi dari registry.
