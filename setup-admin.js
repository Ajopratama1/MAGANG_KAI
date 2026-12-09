const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const dbConfig = { host: 'localhost', port: 3309, user: 'root', password: 'Ajo010505', database: 'db_kai_lisensi' };

async function setup() {
    try {
        const connection = await mysql.createConnection(dbConfig);
        
        // Buat tabel users
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                nipp VARCHAR(50) UNIQUE NOT NULL,
                name VARCHAR(100) NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(20) DEFAULT 'ADMIN'
            )
        `);

        // Enkripsi password "adminkai123"
        const hashedPassword = await bcrypt.hash('adminkai123', 10);

        // Masukkan akun admin (Gunakan INSERT IGNORE agar tidak error jika dijalankan 2x)
        await connection.execute(
            `INSERT IGNORE INTO users (nipp, name, password, role) VALUES ('ADMIN01', 'Admin IT KAI', ?, 'ADMIN')`,
            [hashedPassword]
        );

        console.log('✅ Akun Admin berhasil dibuat!');
        console.log('NIPP: ADMIN01');
        console.log('Password: adminkai123');
        process.exit();
    } catch (error) {
        console.error('❌ Terjadi kesalahan:', error);
        process.exit(1);
    }
}
setup();
