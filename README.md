# Vercel GitHub Repo & ZIP Deployer

Aplikasi web serverless berbasis **Vercel** yang mengikuti alur dan fitur *Termux GitHub Repo & ZIP Deployer*. Seluruh konfigurasi diisi langsung di halaman web tanpa `.env`.

## Fitur
- **Buat Repositori Baru (`/api/repo/create`)**: Membuat repositori baru untuk akun pribadi maupun Organization (Public/Private).
- **Ekstrak & Deploy ZIP (`/api/deploy-zip`)**: Mengekstrak file `.zip` dan mengunggah seluruh berkas ke branch tujuan di GitHub.
- **Opsi Pengaturan Lengkap**:
  - GitHub Personal Access Token
  - Owner / Username / Organization
  - Nama Repositori & Deskripsi
  - Buat sebagai repositori Private
  - Target Branch & Pesan Commit
  - Otomatis buat repositori jika belum ada
  - Hapus folder pembungkus terluar jika di dalam ZIP hanya ada 1 folder utama
  - Simpan & Reset konfigurasi di browser (`localStorage`) serta Salin Log JSON.

## Cara Deploy ke Vercel
1. Ekstrak file ZIP ini dan upload ke repositori GitHub Anda.
2. Import proyek di dashboard **Vercel** lalu klik **Deploy** (tanpa perlu mengatur Environment Variables).
