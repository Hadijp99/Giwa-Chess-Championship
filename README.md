# Catur GIWA (testnet)

Catur 2 pemain dengan taruhan ETH testnet di **GIWA Sepolia** (chain ID 91342).

## Yang sudah dan belum diuji
- Sudah: aturan catur (perft), alur server dengan library blockchain tiruan, tampilan halaman.
- Belum: kompilasi/deploy kontrak, koneksi wallet, dan transaksi asli. Uji sendiri dengan 2 wallet.
- Kontrak belum diaudit. Hanya untuk testnet.

## 1. Siapkan
- Node.js 22 atau lebih baru.
- Wallet (MetaMask/Rabby/OKX) dan ETH testnet: https://www.alchemy.com/faucets/giwa-sepolia
- Buat **wallet baru khusus wasit**, isi sedikit ETH testnet (untuk mencairkan otomatis).

## 2. Deploy kontrak lewat Remix
1. Buka https://remix.ethereum.org, buat file `ChessEscrow.sol`, tempel isi `contracts/ChessEscrow.sol`.
2. Tab Compiler: versi 0.8.24 atau lebih baru, lalu Compile.
3. Di wallet, pindah ke GIWA Sepolia (RPC https://sepolia-rpc.giwa.io).
4. Tab Deploy: Environment "Injected Provider", isi `_referee` dengan **alamat** wallet wasit, klik Deploy.
5. Salin alamat kontrak.

## 3. Jalankan
    cp .env.example .env     # isi CONTRACT_ADDRESS dan REFEREE_PRIVATE_KEY
    npm install
    npm test
    npm start
Buka http://localhost:3000. Untuk menguji sendiri, pakai dua profil browser dengan wallet berbeda.

## Cara bermain
1. Pemain 1: Connect, buat room, kirim link.
2. Pemain 2: buka link, Connect, "Gabung & setor".
3. Pemain 1: klik "Buka". Jam mulai setelah keduanya terhubung.
4. Pemenang menerima 99% dari pot (otomatis, atau tombol "Cairkan hasil").

## Biaya platform
1% dari pot dikirim ke `0xebaB2e42c038376D88D6cdEf850984D47EC7A15b` saat game selesai (menang atau seri).
Batal room dan refund kedaluwarsa tidak dipotong. Alamat dan persentase tertanam di kontrak:
untuk mengubahnya, edit kontrak lalu deploy ulang.

**Penting:** cairkan dalam 24 jam sejak lawan bergabung. Setelah itu siapa pun di antara
pemain bisa memicu refund.

## Mendaftarkan token ERC-20 testnet
1. Di Remix (pakai wallet yang men-deploy), panggil `setToken(alamatToken, true)`.
2. Tambahkan token itu di `TOKENS` pada `public/config.js`, lalu restart server.

## Sebelum dipakai orang lain
- Pasang di hosting dengan HTTPS (server Node harus tetap menyala; bukan hosting statis).
- RPC publik GIWA dibatasi; untuk trafik tinggi pakai penyedia RPC sendiri.
- Jika deploy kontrak baru, hapus `games.json`.
