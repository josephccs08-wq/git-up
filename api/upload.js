const AdmZip = require('adm-zip');

module.exports.config = {
  api: {
    bodyParser: {
      sizeLimit: '4.5mb',
    },
  },
};

function createDebugError(message, details) {
  const err = new Error(message);
  err.details = details;
  return err;
}

module.exports = async function handler(req, res) {
  const logs = [];
  const addLog = (step, status, msg, meta = null) => {
    logs.push({
      time: new Date().toISOString(),
      step,
      status,
      msg,
      ...(meta ? { meta } : {}),
    });
  };

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan. Gunakan POST.' });
  }

  try {
    const {
      token,
      owner,
      repo,
      branch = '',
      targetPath = '',
      commitMessage = 'Upload via GitPush Web',
      fileName,
      fileBase64,
      isZip,
    } = req.body;

    if (!token || !owner || !repo || !fileName || !fileBase64) {
      return res.status(400).json({
        error: 'Konfigurasi belum lengkap. Pastikan Token, Owner, Nama Repo, dan File sudah diisi.',
        logs,
      });
    }

    const cleanOwner = owner.trim();
    const cleanRepo = repo.trim();
    const headers = {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    };

    const baseUrl = `https://api.github.com/repos/${cleanOwner}/${cleanRepo}`;

    // STEP 1: Verifikasi Token & Akses Repositori terlebih dahulu
    addLog('AUTH_CHECK', 'info', `Memeriksa akses ke repositori ${cleanOwner}/${cleanRepo}...`);
    const repoRes = await fetch(baseUrl, { headers });
    const repoData = await repoRes.json();

    if (!repoRes.ok) {
      const scopes = repoRes.headers.get('x-oauth-scopes') || 'Tidak terdeteksi (Fine-grained / Invalid)';
      throw createDebugError(
        `Gagal mengakses repositori '${cleanOwner}/${cleanRepo}' (HTTP ${repoRes.status})`,
        {
          httpStatus: repoRes.status,
          githubMessage: repoData.message,
          documentationUrl: repoData.documentation_url,
          detectedTokenScopes: scopes,
          possibleCauses: [
            repoRes.status === 401
              ? 'Token salah, kedaluwarsa, atau format token tidak valid.'
              : 'Nama Username/Owner atau Nama Repositori salah ketik.',
            'Jika repositori bersifat PRIVATE, Classic Token wajib memiliki centang scope "repo".',
            'Jika memakai Fine-grained Token, pastikan repositori ini dipilih di "Repository access" dan izin "Contents" diatur ke "Read and write".',
          ],
        }
      );
    }

    // Cek izin push/write pada token
    if (repoData.permissions && repoData.permissions.push === false) {
      throw createDebugError('Token hanya memiliki akses baca (Read-Only), tidak memiliki izin Push/Write.', {
        permissions: repoData.permissions,
        solution: 'Buat ulang token dengan izin Write pada Contents / scope repo.',
      });
    }

    const targetBranch = branch.trim() || repoData.default_branch || 'main';
    addLog('AUTH_CHECK', 'success', `Repositori ditemukan (Default branch: ${repoData.default_branch}, Target: ${targetBranch})`);

    // STEP 2: Ekstrak / Siapkan File
    const fileBuffer = Buffer.from(fileBase64, 'base64');
    const cleanTargetDir = targetPath.replace(/^\/+|\/+$/g, '');
    const filesToUpload = [];

    if (isZip) {
      addLog('EXTRACT_ZIP', 'info', `Mengekstrak arsip ${fileName}...`);
      const zip = new AdmZip(fileBuffer);
      const zipEntries = zip.getEntries();

      for (const entry of zipEntries) {
        if (entry.isDirectory || entry.entryName.startsWith('__MACOSX/')) {
          continue;
        }
        const entryPath = entry.entryName.replace(/^\/+/, '');
        const fullPath = cleanTargetDir ? `${cleanTargetDir}/${entryPath}` : entryPath;
        filesToUpload.push({
          path: fullPath,
          contentBase64: entry.getData().toString('base64'),
        });
      }

      if (filesToUpload.length === 0) {
        throw createDebugError('Arsip ZIP kosong atau tidak berisi file yang valid.', {
          zipFileName: fileName,
          totalEntries: zipEntries.length,
        });
      }
      addLog('EXTRACT_ZIP', 'success', `Berhasil mengekstrak ${filesToUpload.length} berkas dari ZIP.`);
    } else {
      const fullPath = cleanTargetDir ? `${cleanTargetDir}/${fileName}` : fileName;
      filesToUpload.push({
        path: fullPath,
        contentBase64: fileBase64,
      });
      addLog('PREPARE_FILE', 'success', `Menyiapkan berkas tunggal: ${fullPath}`);
    }

    // STEP 3: Cek apakah repositori masih kosong (belum ada commit) atau branch sudah ada
    addLog('BRANCH_CHECK', 'info', `Memeriksa status branch '${targetBranch}'...`);
    const refRes = await fetch(`${baseUrl}/git/ref/heads/${targetBranch}`, { headers });

    // KASUS A: REPOSITORI KOSONG (HTTP 409 Git Repository is empty) atau BRANCH BARU (HTTP 404)
    if (refRes.status === 409 || refRes.status === 404) {
      const refErrData = await refRes.json();
      const isEmptyRepo = refRes.status === 409 || (refErrData.message && refErrData.message.toLowerCase().includes('empty'));

      if (isEmptyRepo) {
        addLog('INIT_REPO', 'warning', 'Repositori terdeteksi masih kosong (0 commit). Melakukan inisialisasi commit pertama...');

        // Git Data API (/git/blobs) tidak bisa dipakai pada repo kosong total.
        // Solusi: Upload file pertama menggunakan Contents API untuk membuat branch & initial commit!
        const firstFile = filesToUpload[0];
        const initRes = await fetch(`${baseUrl}/contents/${encodeURI(firstFile.path)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            message: filesToUpload.length === 1 ? commitMessage : `Initial commit: ${firstFile.path}`,
            content: firstFile.contentBase64,
            branch: targetBranch,
          }),
        });

        const initData = await initRes.json();
        if (!initRes.ok) {
          throw createDebugError(`Gagal menginisialisasi repositori kosong pada file '${firstFile.path}'`, {
            httpStatus: initRes.status,
            githubMessage: initData.message,
            targetBranch,
          });
        }

        addLog('INIT_REPO', 'success', `Branch '${targetBranch}' berhasil dibuat dengan file pertama: ${firstFile.path}`);

        // Jika hanya ada 1 file, selesai!
        if (filesToUpload.length === 1) {
          return res.status(200).json({
            success: true,
            uploadedCount: 1,
            commitSha: initData.commit.sha,
            commitUrl: initData.commit.html_url,
            branch: targetBranch,
            files: [firstFile.path],
            logs,
          });
        }

        // Jika masih ada sisa file dari ZIP, hapus file pertama dari antrean dan lanjut via Git Tree API
        filesToUpload.shift();
      } else {
        // Repo tidak kosong, tapi branch yang diminta tidak ada -> buat branch baru dari default_branch!
        addLog('CREATE_BRANCH', 'warning', `Branch '${targetBranch}' belum ada. Membuat dari branch '${repoData.default_branch}'...`);
        const defaultRefRes = await fetch(`${baseUrl}/git/ref/heads/${repoData.default_branch}`, { headers });
        if (!defaultRefRes.ok) {
          throw createDebugError(`Branch target '${targetBranch}' maupun default branch '${repoData.default_branch}' tidak ditemukan.`, {
            requestedBranch: targetBranch,
            defaultBranch: repoData.default_branch,
          });
        }
        const defaultRefData = await defaultRefRes.json();
        const createBranchRes = await fetch(`${baseUrl}/git/refs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ref: `refs/heads/${targetBranch}`,
            sha: defaultRefData.object.sha,
          }),
        });
        if (!createBranchRes.ok) {
          const cbErr = await createBranchRes.json();
          throw createDebugError(`Gagal membuat branch baru '${targetBranch}'`, {
            httpStatus: createBranchRes.status,
            githubMessage: cbErr.message,
          });
        }
        addLog('CREATE_BRANCH', 'success', `Branch baru '${targetBranch}' berhasil dibuat.`);
      }
    } else if (!refRes.ok) {
      const otherErr = await refRes.json();
      throw createDebugError(`Gagal memeriksa branch '${targetBranch}'`, {
        httpStatus: refRes.status,
        githubMessage: otherErr.message,
      });
    }

    // STEP 4: Ambil ulang SHA terbaru dari targetBranch
    const latestRefRes = await fetch(`${baseUrl}/git/ref/heads/${targetBranch}`, { headers });
    const latestRefData = await latestRefRes.json();
    const latestCommitSha = latestRefData.object.sha;

    const commitRes = await fetch(`${baseUrl}/git/commits/${latestCommitSha}`, { headers });
    const commitData = await commitRes.json();
    const baseTreeSha = commitData.tree.sha;
    addLog('GIT_TREE', 'info', `Base commit SHA: ${latestCommitSha.substring(0, 7)}. Mengunggah ${filesToUpload.length} blob...`);

    // STEP 5: Buat Blob untuk setiap file
    const treeItems = [];
    for (const file of filesToUpload) {
      const blobRes = await fetch(`${baseUrl}/git/blobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: file.contentBase64,
          encoding: 'base64',
        }),
      });

      const blobData = await blobRes.json();
      if (!blobRes.ok) {
        throw createDebugError(`Gagal mengunggah blob untuk '${file.path}'`, {
          httpStatus: blobRes.status,
          githubMessage: blobData.message,
          filePath: file.path,
        });
      }

      treeItems.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blobData.sha,
      });
    }

    // STEP 6: Buat Git Tree baru
    const newTreeRes = await fetch(`${baseUrl}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeItems,
      }),
    });
    const newTreeData = await newTreeRes.json();
    if (!newTreeRes.ok) {
      throw createDebugError('Gagal menyusun Git Tree baru', {
        httpStatus: newTreeRes.status,
        githubMessage: newTreeData.message,
      });
    }

    // STEP 7: Buat Commit baru
    const newCommitRes = await fetch(`${baseUrl}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: commitMessage,
        tree: newTreeData.sha,
        parents: [latestCommitSha],
      }),
    });
    const newCommitData = await newCommitRes.json();
    if (!newCommitRes.ok) {
      throw createDebugError('Gagal membuat objek Commit di GitHub', {
        httpStatus: newCommitRes.status,
        githubMessage: newCommitData.message,
      });
    }

    // STEP 8: Update referensi branch (Push)
    const updateRefRes = await fetch(`${baseUrl}/git/refs/heads/${targetBranch}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: newCommitData.sha,
        force: false,
      }),
    });
    const updateRefData = await updateRefRes.json();
    if (!updateRefRes.ok) {
      throw createDebugError(`Gagal memperbarui branch '${targetBranch}' (Push ditolak)`, {
        httpStatus: updateRefRes.status,
        githubMessage: updateRefData.message,
        hint: 'Periksa apakah branch dilindungi (Branch Protection Rules) di pengaturan GitHub.',
      });
    }

    addLog('PUSH_COMPLETE', 'success', `Seluruh berkas berhasil di-push ke branch '${targetBranch}'.`);

    // Kembalikan semua daftar file (termasuk jika file pertama dipakai untuk init repo)
    const allUploadedPaths = treeItems.map((t) => t.path);

    return res.status(200).json({
      success: true,
      uploadedCount: allUploadedPaths.length,
      commitSha: newCommitData.sha,
      commitUrl: `https://github.com/${cleanOwner}/${cleanRepo}/commit/${newCommitData.sha}`,
      branch: targetBranch,
      files: allUploadedPaths,
      logs,
    });
  } catch (error) {
    console.error('Upload Error:', error);
    addLog('ERROR', 'error', error.message, error.details || null);
    return res.status(500).json({
      error: error.message || 'Terjadi kesalahan internal pada server.',
      details: error.details || null,
      logs,
    });
  }
};
