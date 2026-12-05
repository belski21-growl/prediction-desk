# Koordinator Log - Perps Prediction Desk build (5 Des 2026, malam)

- Koordinator: subagent build (parent: lane Web Gigs).
- Perintah user: GAS build malam ini, devnet. Deadline submit 9 Des 04:00 WIB.
- Brief: `~/workspace/web-gigs/perps-build-brief.md`
- Lampiran wajib: `~/workspace/ATURAN-KERJA-BUILDER.md` (dibaca penuh sebelum spawn).
- Skill pusat (INDEKS-PUSAT.md, grep 5 Des 18:54): `solana-dev` 1.0.0 (Build
  Solana dApp; diadopsi 4 Des dari solana-foundation/solana-dev-skill v2.9.0).
  Skill triase: `hackathon-triage` (versi tidak tercantum). Builder wajib baca
  `~/workspace/custom-skills/solana-dev/SKILL.md` + docs pm-AMM.
- BTC live saat build: $43,181 (CoinGecko free API, 5 Des 18:53 WIB).
  Strike market demo: **$44,000** - "Will BTC close above $44,000 on
  Dec 8, 2026?", berakhir 2026-12-08 23:59 UTC, likuiditas awal 50 mUSDC.
- Env terverifikasi 5 Des 18:54: Node v24.22.1, npm 10.9.4, codex
  /opt/hatch-image/bin/codex, gh auth belski21-growl valid. Repo
  belski21-growl/prediction-desk BELUM ADA (ls-remote: Repository not found)
  - builder buat via `gh`. Workdir baru dibuat, kosong.

## Checklist verifikasi brief §3 ATURAN-KERJA-BUILDER.md (dicatat SEBELUM spawn, 5 Des ~18:55 WIB)

- (a) Referensi top-materi + pola spesifik: LOLOS. Brief menyebut docs resmi
  pm-AMM (predict-pm-amm.dev, /hackathon.md, github.com/sparkfun-labs/pm-amm,
  app referensi pm-amm-devnet.vercel.app) + pola yang dipinjam: SDK
  @pm-amm/sdk 34 instruksi, quickstart (dompet + faucet + market 50 mUSDC +
  beli YES 5 menit), helper client.send.* + quoteSwap/marketState/fetchMarkets,
  program ID, faucet, gotcha .cjs/Buffer/6-desimal/429. Studi top-10/20:
  TIDAK BISA - hackathon baru (build window dibuka 1 Des), belum ada entry
  peserta yang terlihat/publik; keterbatasan ini dicatat di sini.
- (b) Path file gambar referensi visual: N/A - build kode (app TypeScript),
  brief tidak berisi aset desain visual. UI diverifikasi koordinator lewat
  screenshot demo di tahap verifikasi, bukan dari gambar referensi.
- (c) Builder sudah melihat gambar referensi: N/A (tidak ada referensi visual).
- (d) Pembagian builder sesuai peta: LOLOS - Codex STRICT untuk kode
  (brief menugaskan Codex STRICT, sesuai peta tugas→builder).
- (e) Checklist dicatat SEBELUM spawn: YA - file ini, 5 Des ~18:55 WIB.
- (f) Tidak ada butir yang berlaku yang GAGAL → brief JALAN.

## Spawn

- Builder: Codex STRICT via subagent runner (agent child, spawn 5 Des ~18:55 WIB).
- Scope child: baca brief + ATURAN-KERJA-BUILDER.md + solana-dev SKILL.md +
  docs pm-AMM; build MVP di workdir; tes unit + live devnet E2E; push ke
  GitHub (repo baru via gh); lapor angka tes + commit + tx hash + Solscan.
- Verifikasi koordinator (setelah child lapor): npm test hijau + build sukses
  (re-run sendiri), live E2E re-cek (tx di Solscan devnet), punctuation +
  secret scan, lalu lapor parent maks 30 baris.

## Perubahan topik demo - keputusan user 5 Des 18:58 (SETUJU)

- Brief bagian "Demo market" di-update parent: seed DUA market (bukan satu
  BTC $44.000): (1) UTAMA "Will coins from Satoshi-attributed (Patoshi
  pattern) wallets move before Dec 31, 2026?" berakhir 31 Des 2026 23:59 UTC,
  aturan resolve ketat di deskripsi market (daftar Patoshi publikasi + cek
  silang on-chain; label Arkham BUKAN satu-satunya sumber - dipalsuin hacker
  5 Des 2026; resolve manual pembuat market); (2) "Will BTC close above
  $50,000 on Dec 8, 2026?" berakhir 8 Des 2026, resolve harga penutupan
  harian BTC/USD CoinGecko 8 Des 2026 (UTC). Loop resolve + claim demo/video
  pakai market uji terpisah ~1 jam; dua market utama tetap terbuka.
- Diteruskan ke builder child (subagent.send, 5 Des ~18:59 WIB, tanpa
  interrupt - child baru jalan ~4 menit, seeding market terjadi di tahap E2E
  akhir; child diminta konfirmasi topik baru di laporannya).
