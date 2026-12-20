# Kontrak API untuk frontend

Frontend hasil generate hanya boleh bergantung pada bentuk HTTP di halaman ini. Pemeriksanya ada di `create-ridhuan-backend/scripts/frontend-contract.mjs` dan berjalan terhadap backend yang hidup. Field tambahan diperbolehkan.

## Yang dijamin di semua backend

| Permintaan | Isi `data` |
|---|---|
| `POST /api/auth/login`, `POST /api/auth/refresh` | `token`, `refreshToken` (tidak ada dalam mode cookie) |
| `GET /api/auth/me` | `id`, `email`, `roleId` |
| `GET /api/users?page=&limit=&search=` | Daftar user, ditambah `meta` pagination |
| `GET /api/users/{id}` | `id`, `email`, `roleId`, `role { id, name, permissions [{ id, name }] }` |
| `GET /api/roles`, `GET /api/roles/{id}` | `id`, `name`, `permissions [{ permission { id, name } }]` |
| `GET /api/permissions` | `id`, `name` |
| `POST /api/notifications`, `GET /api/notifications`, `PATCH /api/notifications/{id}/read` | `id`, `recipientId`, `title`, `body`, `emailStatus`, `readAt`, `createdAt` |

- Respons sukses berisi `success: true`. Respons gagal selalu JSON dengan `success: false` dan `message`.
- `meta` berisi `page`, `limit`, `totalItems`, `totalPages`, `hasNextPage`, `hasPrevPage`.
- Waktu memakai ISO 8601 dengan zona.
- Tabel berlaku untuk profil dengan `rbac` dan `notifications`. Tanpa `rbac`, field role tidak dijamin.

## Yang tidak boleh diandalkan

- Isi `errors`. Bentuknya berbeda antar backend dan tidak ada di FastAPI serta Rust. Tampilkan `message`.
- Status validasi yang persis. Laravel memakai 422, backend lain umumnya 400.
- `accessToken`, `tokenType` dan `expiresIn`. Hanya sebagian backend mengirimnya.
- Teks `message` sebagai kode. Isinya bukan kontrak.
- Jumlah role dan permission dalam satu respons. NestJS membaginya per halaman, jadi daftar pilihan harus membaca `meta`. Rust membatasi daftar role sampai 100.
- `id` dan `name` langsung pada permission di role. Hanya NestJS yang juga mengirim bentuk lama itu.

## Perbedaan Rust yang tercatat

Menghapus perbedaan ini butuh breaking change atau keputusan produk, jadi belum diubah.

| Area | Rust | Tujuh backend lain |
|---|---|---|
| Permission pada role | Array nama | Array objek `{ permission }` |
| Katalog permission | Tetap dan hanya bisa dibaca | Bisa ditambah, diubah, dihapus |
| Nama permission | `roles.read`, `notifications.send` | `manage_users`, `manage_roles` dan lainnya |
| User | Lihat dan ganti role, khusus admin dan butuh `rbac` | CRUD lengkap |
| Ganti role, atur permission | 204 tanpa isi | 200 dengan data |
| Stream notifikasi | Event `notifications`, satu kiriman berisi seluruh daftar | Event `notification`, satu kiriman per item |
| Email tidak diminta | `emailStatus: DISABLED` | `NOT_REQUESTED` |
| Upload | PNG tunggal, tanpa `originalName` dan `createdAt` | Metadata lengkap |
| CORS | Tidak ada, wajib satu origin lewat proxy | `CORS_ORIGINS` |

## Celah yang tersisa

`GET /api/auth/me` belum memuat daftar permission di backend mana pun. Detail user memuatnya, tetapi butuh izin mengelola user. Frontend belum bisa menyusun menu sesuai izin untuk pengguna biasa sampai celah ini ditutup.

## Menjalankan pemeriksa

Gunakan database sekali pakai, karena pemeriksa membuat satu notifikasi dan satu sesi. `CONTRACT_EMAIL` dan `CONTRACT_PASSWORD` harus milik administrator.

```sh
node create-ridhuan-backend/scripts/frontend-contract.mjs fastapi http://127.0.0.1:8000
node --test create-ridhuan-backend/scripts/test-frontend-contract.mjs
```
