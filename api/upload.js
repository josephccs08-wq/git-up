const AdmZip = require('adm-zip');

module.exports.config = {
  api: {
    bodyParser: {
      sizeLimit: '4.5mb',
    },
  },
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan. Gunakan POST.' });
  }

  try {
    const {
      token,
      owner,
      repo,
      branch = 'main',
      targetPath = '',
      commitMessage = 'Upload via Web Uploader',
      fileName,
      fileBase64,
      isZip,
    } = req.body;

    if (!token || !owner || !repo || !fileName || !fileBase64) {
      return res.status(400).json({
        error: 'Konfigurasi belum lengkap. Pastikan Token, Owner, Nama Repo, dan File sudah diisi.',
      });
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    };

    const baseUrl = `https://api.github.com/repos/${owner}/${repo}`;
    const fileBuffer = Buffer.from(fileBase64, 'base64');
    const cleanTargetDir = targetPath.replace(/^\/+|\/+$/g, '');

    const filesToUpload = [];

    if (isZip) {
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
        return res.status(400).json({ error: 'Arsip ZIP kosong atau tidak memiliki file valid.' });
      }
    } else {
      const fullPath = cleanTargetDir ? `${cleanTargetDir}/${fileName}` : fileName;
      filesToUpload.push({
        path: fullPath,
        contentBase64: fileBase64,
      });
    }

    // 1. Ambil SHA commit terakhir pada branch target
    const refRes = await fetch(`${baseUrl}/git/ref/heads/${branch}`, { headers });
    if (!refRes.ok) {
      const errData = await refRes.json();
      throw new Error(`Branch '${branch}' tidak ditemukan atau akses ditolak: ${errData.message || refRes.statusText}`);
    }
    const refData = await refRes.json();
    const latestCommitSha = refData.object.sha;

    // 2. Ambil Base Tree SHA
    const commitRes = await fetch(`${baseUrl}/git/commits/${latestCommitSha}`, { headers });
    if (!commitRes.ok) {
      throw new Error('Gagal membaca informasi commit terakhir dari GitHub.');
    }
    const commitData = await commitRes.json();
    const baseTreeSha = commitData.tree.sha;

    // 3. Unggah setiap file sebagai Git Blob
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

      if (!blobRes.ok) {
        const errBlob = await blobRes.json();
        throw new Error(`Gagal memproses file ${file.path}: ${errBlob.message}`);
      }

      const blobData = await blobRes.json();
      treeItems.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blobData.sha,
      });
    }

    // 4. Buat Git Tree baru
    const newTreeRes = await fetch(`${baseUrl}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeItems,
      }),
    });

    if (!newTreeRes.ok) {
      const errTree = await newTreeRes.json();
      throw new Error(`Gagal menyusun struktur folder (Tree): ${errTree.message}`);
    }
    const newTreeData = await newTreeRes.json();

    // 5. Buat Commit baru
    const newCommitRes = await fetch(`${baseUrl}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: commitMessage,
        tree: newTreeData.sha,
        parents: [latestCommitSha],
      }),
    });

    if (!newCommitRes.ok) {
      const errCommit = await newCommitRes.json();
      throw new Error(`Gagal membuat commit: ${errCommit.message}`);
    }
    const newCommitData = await newCommitRes.json();

    // 6. Perbarui referensi branch (Push)
    const updateRefRes = await fetch(`${baseUrl}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: newCommitData.sha,
        force: false,
      }),
    });

    if (!updateRefRes.ok) {
      const errUpdate = await updateRefRes.json();
      throw new Error(`Gagal melakukan push ke branch '${branch}': ${errUpdate.message}`);
    }

    return res.status(200).json({
      success: true,
      uploadedCount: filesToUpload.length,
      commitSha: newCommitData.sha,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${newCommitData.sha}`,
      files: filesToUpload.map((f) => f.path),
    });
  } catch (error) {
    console.error('Upload Error:', error);
    return res.status(500).json({
      error: error.message || 'Terjadi kesalahan internal pada server.',
    });
  }
};
