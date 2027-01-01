# Siapa Cepat

Game teka-teki multiplayer dalam Bahasa Melayu. Soalan keluar serentak pada semua telefon, dan pemain yang jawab betul paling pantas dapat sekeping kuih. Paling banyak kuih, dialah juara.

Main di: https://siapacepat.mathsyafiq.com

## Cara main

1. Host masukkan nama dan buka sesi. Kod 4 huruf, QR dan pautan akan keluar.
2. Pemain imbas QR atau buka pautan, masukkan nama, dan tekan **Saya sedia**.
3. Host pilih bilangan round, masa dan jenis soalan, kemudian tekan **Play** bila semua dah sedia.

Ada 344 soalan dalam 9 kategori: teka-teki, logik, matematik, pengetahuan am, Malaysia, sains, teka emoji, peribahasa dan bahasa. Peranti host ingat soalan yang dah keluar, jadi soalan baru ditanya dulu walaupun dalam sesi lain. Bila semua dah keluar, soalan yang paling lama tak keluar ditanya dulu.

Hingga 40 pemain setiap sesi. Kalau host terputus, pemain lain boleh ambil alih.

## Fail

- `index.html`: keseluruhan game. Fail ini dibina daripada `src/`, jadi jangan edit terus
- `src/bank.js`: bank soalan. Tambah atau ubah soalan di sini
- `src/`: kod sumber yang lain
- `build.py`: jalankan `python3 build.py` selepas ubah apa-apa dalam `src/`
- `lib/`: Firebase dan penjana QR
- `database.rules.json`: peraturan akses Firebase
- `apps-script/`: versi Google Apps Script, soalan boleh diedit dalam Google Sheet

## Firebase

Game ini berkongsi projek Firebase `robomath-1cd81` dengan [Duel Robot Kira](https://github.com/mathsyafiq/duel-robot-kira). Siapa Cepat hanya guna bahagian `sc`. `database.rules.json` di sini ialah peraturan **penuh** untuk kedua-dua game, jadi guna fail ini bila nak kemas kini peraturan. Had percuma 100 peranti serentak dikongsi kedua-dua game.

## Data

Hanya nama panggilan dan jawapan disimpan, tanpa log masuk. Senarai soalan yang dah keluar disimpan dalam pelayar setiap peranti sahaja. Sesi dipadam bila pemain terakhir keluar. Sesi yang ditinggalkan dipadam selepas 6 jam, bila ada sesi baru dibuka.

## Hak cipta

© 2026 [mathsyafiq.com](https://mathsyafiq.com). Hak cipta terpelihara.
