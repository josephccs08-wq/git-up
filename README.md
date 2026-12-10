# GitPush Uploader v2 (Vercel + GitHub API)

Aplikasi web minimalis untuk mengunggah berkas satuan atau mengekstrak arsip `.zip` secara otomatis langsung ke repositori GitHub.

## Perbaikan di Versi 2.0
1. **Auto-Init Repositori Kosong:** Tidak akan lagi gagal dengan error `Not Found` saat mengunggah ke repositori GitHub yang baru dibuat (0 commit). Script otomatis menginisialisasi branch dan commit pertama.
2. **Auto-Detect Default Branch:** Jika kolom Branch dikosongkan, sistem otomatis mendeteksi `default_branch` repositori (baik `main` maupun `master`).
3. **Log Eksekusi & Diagnostik Detail:** Menampilkan tahapan proses (`AUTH_CHECK`, `EXTRACT_ZIP`, `BRANCH_CHECK`, `INIT_REPO`, `GIT_TREE`, `PUSH_COMPLETE`), kode HTTP, pesan asli GitHub API, *token scopes* yang terdeteksi, serta tombol **Salin Log**.
