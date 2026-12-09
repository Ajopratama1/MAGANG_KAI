const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// ==========================================
// 1. INISIALISASI APP (Wajib di urutan atas)
// ==========================================
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// 2. KONFIGURASI
// ==========================================
const JWT_SECRET = 'kai_secret_2026';
const dbConfig = {
    host: 'localhost',
    port: 3309,
    user: 'root',
    password: 'Ajo010505',
    database: 'db_kai_lisensi'
};

// ==========================================
// 3. MIDDLEWARE PENGAMAN (Verify Token)
// ==========================================
function verifyToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) return res.status(401).json({ error: 'Akses ditolak. Anda belum login.' });

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded; // Menyimpan identitas admin
        next(); // Loloskan ke proses selanjutnya
    } catch (err) {
        res.status(403).json({ error: 'Sesi login kedaluwarsa, silakan login ulang.' });
    }
}

// ==========================================
// 4. KUMPULAN ENDPOINT API
// ==========================================

// --- ENDPOINT LOGIN (Tanpa verifyToken agar bisa diakses publik) ---
app.post('/api/login', async (req, res) => {
    const { nipp, password } = req.body;
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        const [rows] = await connection.execute('SELECT * FROM users WHERE nipp = ?', [nipp]);
        
        if (rows.length === 0) return res.status(401).json({ error: 'NIPP tidak ditemukan di sistem.' });
        
        const user = rows[0];
        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) return res.status(401).json({ error: 'Kata sandi salah.' });

        // Jika berhasil, buat tiket token berlaku 1 hari
        const token = jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '1d' });
        res.status(200).json({ message: 'Login berhasil', token });
    } catch (error) {
        res.status(500).json({ error: 'Terjadi kesalahan server saat login.' });
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT DAFTAR FORMULIR (Dashboard) ---
app.get('/api/formulir', verifyToken, async (req, res) => {
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        // Mengambil semua form, diurutkan dari yang terbaru
        const [rows] = await connection.execute('SELECT * FROM formulir_lisensi ORDER BY created_at DESC');
        res.status(200).json(rows);
    } catch (error) {
        console.error(error);
        res.status(500).send('Terjadi kesalahan saat mengambil data.');
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT DETAIL SATU FORMULIR ---
app.get('/api/formulir/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        
        // Ambil data header form (Master)
        const [formRows] = await connection.execute('SELECT * FROM formulir_lisensi WHERE id = ?', [id]);
        if (formRows.length === 0) return res.status(404).send('Dokumen tidak ditemukan');

        // Ambil data baris lisensi (Detail) berdasarkan id_formulir
        const [detailRows] = await connection.execute('SELECT * FROM detail_lisensi WHERE id_formulir = ?', [id]);

        // Gabungkan lalu kirim ke frontend
        res.status(200).json({
            master: formRows[0],
            details: detailRows
        });

    } catch (error) {
        console.error(error);
        res.status(500).send('Terjadi kesalahan saat mengambil detail.');
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT SIMPAN DATA BARU ---
app.post('/api/simpan', verifyToken, async (req, res) => {
    const { tanggal, business_area, details } = req.body;
    let connection;

    try {
        connection = await mysql.createConnection(dbConfig);
        await connection.beginTransaction();

        // Auto Generate No Ref = DD/MM/YYYY dari tanggal dokumen dibuat
        const tglObj = new Date(tanggal);
        const no_ref = `${String(tglObj.getDate()).padStart(2, '0')}/${String(tglObj.getMonth() + 1).padStart(2, '0')}/${tglObj.getFullYear()}`;

        // Insert Master
        const [resultHeader] = await connection.execute(
            'INSERT INTO formulir_lisensi (no_ref, tanggal, business_area) VALUES (?, ?, ?)',
            [no_ref, tanggal, business_area]
        );
        const idFormulir = resultHeader.insertId;

        // Insert Detail (Tambah tanggal_expired)
        for (let detail of details) {
            await connection.execute(
                'INSERT INTO detail_lisensi (id_formulir, nama_perangkat_lunak, produsen_perangkat_lunak, nomor_lisensi, jumlah_lisensi, tanggal_expired) VALUES (?, ?, ?, ?, ?, ?)',
                [idFormulir, detail.nama_perangkat_lunak, detail.produsen_perangkat_lunak, detail.nomor_lisensi, detail.jumlah_lisensi, detail.tanggal_expired]
            );
        }

        await connection.commit();
        res.status(200).json({ message: 'Data Lisensi berhasil disimpan!' });
    } catch (error) {
        if (connection) await connection.rollback();
        res.status(500).send('Error menyimpan data.');
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT UPDATE / EDIT FORMULIR ---
app.put('/api/formulir/:id', verifyToken, async (req, res) => {
    const { id } = req.params;
    const { business_area, details } = req.body; // Tanggal dan No Ref tidak diubah
    let connection;

    try {
        connection = await mysql.createConnection(dbConfig);
        await connection.beginTransaction();

        // 1. Update data Master (Business Area)
        await connection.execute(
            'UPDATE formulir_lisensi SET business_area = ? WHERE id = ?',
            [business_area, id]
        );

        // 2. Hapus seluruh detail lisensi yang lama
        await connection.execute('DELETE FROM detail_lisensi WHERE id_formulir = ?', [id]);

        // 3. Masukkan detail lisensi yang baru (hasil editan)
        for (let detail of details) {
            await connection.execute(
                'INSERT INTO detail_lisensi (id_formulir, nama_perangkat_lunak, produsen_perangkat_lunak, nomor_lisensi, jumlah_lisensi, tanggal_expired) VALUES (?, ?, ?, ?, ?, ?)',
                [id, detail.nama_perangkat_lunak, detail.produsen_perangkat_lunak, detail.nomor_lisensi, detail.jumlah_lisensi, detail.tanggal_expired]
            );
        }

        await connection.commit();
        res.status(200).json({ message: 'Data Lisensi berhasil diperbarui!' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error(error);
        res.status(500).send('Error memperbarui data.');
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT DASHBOARD ALERT (Mendekati Expired <= 3 Bulan) ---
app.get('/api/alerts', verifyToken, async (req, res) => {
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        // Query mencari lisensi yg expired atau sisa waktunya <= 90 hari, dibatasi 10 data
        const query = `
            SELECT d.*, f.business_area 
            FROM detail_lisensi d 
            JOIN formulir_lisensi f ON d.id_formulir = f.id 
            WHERE d.tanggal_expired <= DATE_ADD(CURDATE(), INTERVAL 3 MONTH) 
            ORDER BY d.tanggal_expired ASC 
            LIMIT 10
        `;
        const [rows] = await connection.execute(query);
        res.status(200).json(rows);
    } catch (error) {
        res.status(500).send('Error mengambil data alert.');
    } finally {
        if (connection) await connection.end();
    }
});

// --- ENDPOINT DELETE ---
app.delete('/api/formulir/:id', verifyToken, async (req, res) => {
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        // Karena di database kita pakai ON DELETE CASCADE, menghapus master otomatis menghapus detailnya
        await connection.execute('DELETE FROM formulir_lisensi WHERE id = ?', [req.params.id]);
        res.status(200).json({ message: 'Formulir berhasil dihapus.' });
    } catch (error) {
        res.status(500).send('Error menghapus data.');
    } finally {
        if (connection) await connection.end();
    }
});

// ==========================================
// 5. JALANKAN SERVER
// ==========================================
const PORT = 3000;
app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
});