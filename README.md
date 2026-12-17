# 🛡️ Ödeme Bekçisi

IdeaSoft mağazaları için **hatalı ve yarım kalan ödemeleri** yakalayıp mağaza ekibine anında haber veren küçük bir otomasyon.
Tamamen **Google Apps Script** üzerinde çalışır: sunucu yok, ek maliyet yok.

> Müşteri sepeti doldurdu, adresini girdi, kart bilgisini yazdı… ve ödeme bankadan döndü.
> Ödeme Bekçisi bunu birkaç dakika içinde size bildirir, siz de müşteriyi arayıp satışı kurtarırsınız.

## Neler yapar?

| Bildirim | Ne zaman |
|---|---|
| ✅ **Başarılı ödeme** / 🛒 **Yeni sipariş** | Her yeni siparişte: müşteri, tutar, ödeme tipi; sepetten ya da "ödemedi" uyarısından sonra geldiyse bunu da belirtir |
| ❌ **Hatalı ödeme** | Ödeme bankadan reddedilince (en geç 5 dk) |
| ⏳ **Sonuçlanmamış ödeme** | Ödeme 10 dakikadan uzun süre yarım kalınca (3D ekranında takılma vb.) |
| 💳 **Adresini girdi, ödemeyi tamamlamadı** | Müşteri teslimat bilgilerini girip 15 dk içinde sipariş vermezse |
| 📊 **Günlük rapor** | Her gece ~00:05: başarılı / onay bekleyen / hatalı ödemeler, ciro, ödeme başarı oranı, kurtarılabilir tutar |
| ⚠️ **Bekçi çalışamıyor** | Bağlantı koparsa, günde en fazla bir kez |

İsteğe bağlı: sepet bildirimleri (yeni sepet, siparişe dönmeden bekleyen sepet), Telegram ve WhatsApp (CallMeBot) kanalı.

## 📬 Bildirim örnekleri

Aşağıdaki örneklerdeki müşteri, tutar ve sipariş bilgileri **uydurmadır**. E-postada kalın yazılar ve bağlantılar tıklanabilir görünür.

<details open>
<summary><b>✅ Başarılı ödeme</b></summary>

```text
Konu: BAŞARILI ÖDEME · magazaniz

✅ BAŞARILI ÖDEME · magazaniz
Sipariş: 100245
Müşteri: Elif Yıldız
Tutar: 1.849,90 TL
Ödeme: Kredi Kartı
🛒 Sepetten / adresten siparişe döndü (18 dk)
✅ Daha önce "ödemeyi tamamlamadı" diye bildirilen müşteri siparişini tamamladı.
Zaman: 17.12.2026 14:32
Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>🛒 Yeni sipariş (Havale / EFT, kapıda ödeme)</b></summary>

```text
Konu: YENİ SİPARİŞ · magazaniz

🛒 YENİ SİPARİŞ · magazaniz
Sipariş: 100246
Müşteri: Burak Şahin
Tutar: 3.200,00 TL
Ödeme: Havale / EFT
Ödeme durumu: waiting_for_approval
Zaman: 17.12.2026 15:05
Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>❌ Hatalı ödeme</b></summary>

```text
Konu: HATALI ÖDEME · magazaniz

❌ HATALI ÖDEME · magazaniz
Sipariş: 100247
Müşteri: Ayşe Demir
Telefon: 0532 000 00 00
E-posta: ayse@ornek.com
Tutar: 1.250,00 TL
Ödeme: Kredi Kartı · Örnek Bank
Hata: Yetersiz bakiye
Zaman: 17.12.2026 16:41

👉 Müşteriyi arayıp ödemeyi tamamlamasına yardım edebilirsiniz.
WhatsApp'tan yaz: https://wa.me/905320000000
Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>⏳ Sonuçlanmamış ödeme</b></summary>

```text
Konu: SONUÇLANMAMIŞ ÖDEME · magazaniz

⏳ SONUÇLANMAMIŞ ÖDEME · magazaniz
Sipariş: 100248
Müşteri: Mert Aydın
Tutar: 760,00 TL
Ödeme: Kredi Kartı · 3D Secure
Zaman: 17.12.2026 18:02

👉 Bankadan tutarın geçip geçmediğini kontrol edin; geçtiyse panelde siparişi Taşı ile normal siparişlere aktarın.
Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>💳 Adresini girdi, ödemeyi tamamlamadı</b></summary>

```text
Konu: Teslimat bilgilerini girdi, ödemeyi tamamlamadı · 15 dk · magazaniz

💳 Teslimat bilgilerini girdi, ödemeyi tamamlamadı · 15 dk · magazaniz
Müşteri: Zeynep Koç
Telefon: 0555 000 00 00
E-posta: zeynep@ornek.com
Adres: Kadıköy / İstanbul

👉 Satın almaya çok yakındı. Siparişini tamamlamasına yardım etmek için arayabilirsiniz
   (kampanya / indirim mesajı göndermeyin; ticari ileti izni gerekir).
WhatsApp'tan yaz: https://wa.me/905550000000
Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>📊 Günlük sipariş raporu (her gece ~00:05)</b></summary>

```text
Konu: GÜNLÜK SİPARİŞ RAPORU · 16.12.2026 · magazaniz

📊 GÜNLÜK SİPARİŞ RAPORU · 16.12.2026 · magazaniz

✅ Başarılı sipariş: 14 · 21.480,50 TL
🕓 Onay bekleyen (Havale/EFT vb.): 3 · 4.120,00 TL
❌ Hatalı ödeme: 2 · 2.010,00 TL
⏳ Sonuçlanmamış ödeme: 1 · 760,00 TL

💰 Günün cirosu: 25.600,50 TL
🛒 Ortalama sepet: 1.534,32 TL
📈 Ödeme başarı oranı: %85
💸 Kurtarılabilir tutar: 2.770,00 TL

Aranacak müşteriler:
• Ayşe Demir · 1.250,00 TL · 0532 000 00 00 · Yetersiz bakiye
• Can Öztürk · 760,00 TL · 0541 000 00 00 · Kart limiti aşıldı
• Mert Aydın · 760,00 TL

Panele git: https://magazaniz.myideasoft.com/panel
```
</details>

<details>
<summary><b>⚠️ Bekçi çalışamıyor (yalnızca kurulumu yapan kişiye)</b></summary>

```text
Konu: ⚠️ Ödeme Bekçisi çalışamıyor · magazaniz

Mağaza: https://magazaniz.myideasoft.com
Hata: YETKI_YOK: invalid_grant

Çözüm: Script editöründe adim1_ayarlariKaydetVeYetkiLinkiAl fonksiyonunu çalıştırın,
çıkan linki mağaza paneline girişli tarayıcıda açıp izin verin. Sonra test_durum ile kontrol edin.

Bu uyarı günde en fazla bir kez gönderilir.
```
</details>

## Öne çıkanlar

- 🔐 **OAuth 2.0**: IdeaSoft Admin API yetkilendirmesi ve otomatik token yenileme
- 👀 **Yalnızca okuma**: siparişlere ve ödemelere hiçbir şekilde dokunmaz
- 📉 **Kota yönetimi**: Gmail'in günlük gönderim sınırına yaklaşınca önce önemsiz bildirimleri atlar, gece raporu ve hata uyarısı için hak bırakır
- 🔁 **Tekrar yok**: her kayıt yalnızca bir kez bildirilir; ilk kurulumda eski kayıtlar için bildirim yağmaz
- 🧑‍⚖️ **KVKK dostu**: TC kimlik numarası bildirimlere yazılmaz; iletişim izni olmayan müşteriler için ticari mesaj uyarısı gösterir

## Kurulum

### 1. IdeaSoft API anahtarı
Panel › **Entegrasyonlar › API** bölümünden yeni bir API uygulaması oluşturun.
**İzin Yönetimi**'nde şu okuma izinlerini açın: **Sipariş**, **Ödeme** (sepet bildirimi isterseniz: **Aktif Sepet**, **Sipariş Öncesi Bilgi**).

### 2. Apps Script projesi
1. [script.google.com](https://script.google.com) › **Yeni proje**
2. `Kod.gs` dosyasının içeriğini yapıştırın ve kaydedin.
3. **Dağıt › Yeni dağıtım › Web uygulaması** seçin. *Erişimi olanlar*: **Herkes**. Çıkan `/exec` ile biten adresi kopyalayın.
4. Bu adresi IdeaSoft API uygulamanızda **Yönlendirme (Redirect) adresi** olarak kaydedin.

### 3. Ayarlar
`Kod.gs` dosyasının en üstündeki `AYAR` bölümünü doldurun:

```js
magaza: 'https://MAGAZANIZ.myideasoft.com',
clientId: 'CLIENT_ID',
clientSecret: 'CLIENT_SECRET',
redirectUri: 'WEB_UYGULAMASI_EXEC_ADRESI',
eposta: 'bildirim@ornek.com',      // bildirimler
hataEposta: 'teknik@ornek.com',    // yalnızca "bekçi çalışamıyor" uyarıları
```

### 4. Başlatma
1. `adim1_ayarlariKaydetVeYetkiLinkiAl` fonksiyonunu çalıştırın. Günlük'e yazılan linki, mağaza paneline giriş yapılmış tarayıcıda açıp **izin verin**.
2. `adim2_bekciyiBaslat` fonksiyonunu çalıştırın. 5 dakikalık kontrol ve gece raporu kurulur, deneme e-postası gelir.
3. `test_durum` ile her şeyin aktif olduğunu kontrol edin.

## Faydalı fonksiyonlar

| Fonksiyon | Ne yapar |
|---|---|
| `test_durum` | Zamanlayıcılar, bağlantı, mail hakkı ve son sorunlu ödemeler |
| `test_ornekBildirim` | Örnek bir "hatalı ödeme" bildirimi gönderir |
| `test_gunlukRapor` | Bugünün raporunu hemen gönderir |
| `test_teshis` | API izinlerini tek tek dener |
| `bekciyiDurdur` | Tüm zamanlayıcıları siler |
| `zamanlayiciyiGuncelle` | `kontrolDk` değiştirildikten sonra çalıştırılır |

## Ayar ipuçları

- `basariliBildir: true` → her başarılı ödeme / yeni sipariş için anında bildirim. Mail hakkını korumak için `false` yapabilirsiniz; başarılı siparişler gece raporunda yine görünür.
- `sepetMod: 'kapali' | 'aninda' | 'bekleyen' | 'ikisi'` → sepet bildirimleri.
- `odemeAdimiBekleDk: 15` → "adresini girdi, ödemedi" bildirimi için bekleme (0: kapalı).
- Ücretsiz Gmail hesabı günde ~100 mail gönderebilir; yoğun mağazalarda Telegram kanalını da açın.

## ⚠️ Güvenlik

- **Client Secret'ı asla paylaşmayın** ve bu depoya gerçek değerleri yüklemeyin.
- Telegram bot anahtarınızı ve WhatsApp API anahtarlarınızı gizli tutun.
- WhatsApp için kullanılan CallMeBot kişisel kullanım içindir; müşterilere kampanya / ticari mesaj göndermek için ticari ileti izni (İYS) gerekir.

## Lisans

MIT
