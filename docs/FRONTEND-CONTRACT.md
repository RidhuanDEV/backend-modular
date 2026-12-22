# Kontrak API untuk frontend

Frontend hasil generate hanya boleh bergantung pada bentuk HTTP di halaman ini. Pemeriksanya ada di `create-ridhuan-backend/scripts/frontend-contract.mjs` dan berjalan terhadap backend yang hidup. Field tambahan diperbolehkan.

## Yang dijamin di semua backend

| Permintaan | Isi `data` |
|---|---|
| `POST /api/auth/login`, `POST /api/auth/refresh` | `token`, `refreshToken` (tidak ada dalam mode cookie) |
| `GET /api/auth/me` | `id`, `email`, `roleId`, `permissions` (daftar nama) |
| `GET /api/users?page=&limit=&search=` | Daftar user, ditambah `meta` pagination |
| `GET /api/users/{id}` | `id`, `email`, `roleId`, `role { id, name, permissions [{ id, name }] }` |
| `GET /api/roles`, `GET /api/roles/{id}` | `id`, `name`, `permissions [{ permission { id, name } }]` |
| `GET /api/permissions` | `id`, `name` |
| `GET /api/notifications/stream` | Event `notification` per item. `id` event adalah `id` notifikasi, `Last-Event-ID` melanjutkan dari sana |
| `POST /api/upload`, `GET /api/upload/{id}` | `id`, `originalName`, `mimeType`, `size`, `createdAt` |
| `POST /api/notifications`, `GET /api/notifications`, `PATCH /api/notifications/{id}/read` | `id`, `recipientId`, `title`, `body`, `emailStatus`, `readAt`, `createdAt` |

- Respons sukses berisi `success: true`. Respons gagal selalu JSON dengan `success: false` dan `message`.
- Setiap respons gagal membawa `X-Request-ID`. Respons 401 juga membawa `WWW-Authenticate: Bearer`. Database yang mati menghasilkan 503, bukan 500.
- `meta` berisi `page`, `limit`, `totalItems`, `totalPages`, `hasNextPage`, `hasPrevPage`.
- Waktu memakai ISO 8601 dengan zona.
- Tabel berlaku untuk profil dengan `rbac` dan `notifications`. Tanpa `rbac`, field role dan `permissions` tidak dijamin.
- `permissions` dibaca langsung dari database dan hanya untuk menampilkan atau menyembunyikan UI. Server tetap memeriksa izin pada setiap endpoint, dari database atau dari cache akses (paling lama 60 detik, dihapus begitu izin berubah). Ambil ulang `me` setelah respons 403 atau setelah role berubah.

## Batas input yang sama di semua backend

Frontend memakai batas yang sama di `src/core/api/schemas.ts`. Mengubah satu angka berarti mengubah semua backend, ketiga frontend, dan tabel ini.

| Field | Aturan |
|---|---|
| `email` | Alamat yang sah, paling panjang 255 karakter |
| `password` baru | Paling sedikit 6 karakter, paling besar 72 byte |
| `name` role | 1 sampai 64 karakter, tidak boleh hanya spasi |
| `name` permission | 1 sampai 128 karakter, tidak boleh hanya spasi |
| `permissionIds` | Paling sedikit satu, tidak boleh berulang |
| `title` notifikasi | 1 sampai 160 karakter dalam satu baris |
| `body` notifikasi | 1 sampai 4000 karakter, tidak boleh hanya spasi |
| `page`, `limit` | Bilangan bulat mulai 1, `limit` paling besar 100 |
| `sortBy` | `email`, `createdAt` atau `updatedAt` |
| `file` | PNG, JPEG atau PDF, bawaan paling besar 10 MiB (`UPLOAD_MAX_BYTES`) |

Backend menolak semua selain itu: field atau parameter query yang tidak dikenal, `null` pada field opsional, angka di tempat teks, dan JSON yang rusak.

## Yang tidak boleh diandalkan

- Isi `errors`. Bentuknya berbeda antar backend dan tidak ada di FastAPI serta Rust. Tampilkan `message`.
- Status validasi yang persis. Laravel memakai 422, backend lain umumnya 400.
- `accessToken`, `tokenType` dan `expiresIn`. Hanya sebagian backend mengirimnya.
- Teks `message` sebagai kode. Isinya bukan kontrak.
- Jumlah role dan permission dalam satu respons. NestJS membaginya per halaman, jadi daftar pilihan harus membaca `meta`.
- `id` dan `name` langsung pada permission di role. Hanya NestJS yang juga mengirim bentuk lama itu.

## Kekhususan Rust

Bentuk API Rust sama dengan tujuh backend lain. Yang berbeda hanya cara memasangnya:

- Cookie refresh aktif lewat header `X-Requested-With: XMLHttpRequest`, tanpa pengaturan.
- Tidak ada CORS. Halaman dan API harus satu alamat lewat proxy, seperti pada frontend yang tersedia.
- Tanpa `rbac`, hanya administrator yang boleh mengirim notifikasi.

## Frontend yang tersedia

Template `modular-react`, `modular-vue` dan `modular-angular` memakai kontrak ini dengan kedelapan backend. `create-ridhuan-backend my-app --frontend react` membuat keduanya sekaligus. Refresh token harus dikirim sebagai cookie (`REFRESH_TOKEN_TRANSPORT=cookie`).

## Menjalankan pemeriksa

Pemeriksa ketiga memastikan dokumen OpenAPI lengkap dan respons error seragam, jadi `/docs` harus aktif. Gunakan database sekali pakai, karena pemeriksa membuat dua notifikasi, satu file, satu user dan beberapa sesi. Pemeriksa kedua mengirim sekitar 110 permintaan yang salah, jadi naikkan dulu batas permintaan. `CONTRACT_EMAIL` dan `CONTRACT_PASSWORD` harus milik administrator.

```sh
node create-ridhuan-backend/scripts/frontend-contract.mjs fastapi http://127.0.0.1:8000
node create-ridhuan-backend/scripts/strict-validation.mjs fastapi http://127.0.0.1:8000
node create-ridhuan-backend/scripts/api-contract.mjs fastapi http://127.0.0.1:8000
node --test create-ridhuan-backend/scripts/test-frontend-contract.mjs create-ridhuan-backend/scripts/test-api-contract.mjs
```
