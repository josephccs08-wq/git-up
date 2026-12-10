# GitPush Uploader (Vercel + GitHub API)

Aplikasi web minimalis untuk mengunggah berkas satuan atau mengekstrak arsip `.zip` secara otomatis langsung ke repositori GitHub dalam satu kali commit.

## Fitur Utama
- **Tanpa `.env`**: Seluruh konfigurasi (GitHub Token, Owner, Repo, Branch, Folder Tujuan) diatur langsung melalui antarmuka web dan tersimpan otomatis di `localStorage` browser.
- **Ekstrak ZIP Otomatis**: Mendeteksi file `.zip` secara otomatis, mengekstrak struktur folder di memori, dan mengunggah semua isinya dalam 1 commit menggunakan GitHub Git Tree API.
- **Desain Rapi & Minimalis**: Dilengkapi fitur *drag-and-drop*, indikator ukuran file, tombol tampilkan/sembunyikan token, dan daftar file hasil unggahan.

## Cara Deploy ke Vercel
1. Ekstrak file ZIP ini.
2. Upload seluruh isi folder ke repositori GitHub baru atau jalankan `vercel` melalui Vercel CLI.
3. Tidak perlu menambahkan Environment Variables apa pun di dashboard Vercel.
4. Buka URL hasil deploy, masukkan **GitHub Personal Access Token** (`repo` scope), **Username**, dan **Nama Repo**, lalu klik **Simpan**.
