# 🛡️ Ödeme Bekçisi

IdeaSoft mağazaları için **hatalı ve yarım kalan ödemeleri** yakalayıp mağaza ekibine anında haber veren küçük bir otomasyon.
Tamamen **Google Apps Script** üzerinde çalışır: sunucu yok, ek maliyet yok.

> Müşteri sepeti doldurdu, adresini girdi, kart bilgisini yazdı… ve ödeme bankadan döndü.
> Ödeme Bekçisi bunu birkaç dakika içinde size bildirir, siz de müşteriyi arayıp satışı kurtarırsınız.

## Neler yapar?

| Bildirim | Ne zaman |
|---|---|
| ❌ **Hatalı ödeme** | Ödeme bankadan reddedilince (en geç 5 dk) |
| ⏳ **Sonuçlanmamış ödeme** | Ödeme 10 dakikadan uzun süre yarım kalınca (3D ekranında takılma vb.) |
| 💳 **Adresini girdi, ödemeyi tamamlamadı** | Müşteri teslimat bilgilerini girip 15 dk içinde sipariş vermezse |
| 📊 **Günlük rapor** | Her gece ~00:05: başarılı / onay bekleyen / hatalı ödemeler, ciro, ödeme başarı oranı, kurtarılabilir tutar |
| ⚠️ **Bekçi çalışamıyor** | Bağlantı koparsa, günde en fazla bir kez |

İsteğe bağlı: ✅ başarılı ödeme / 🛒 yeni sipariş bildirimleri, sepet bildirimleri, Telegram ve WhatsApp (CallMeBot) kanalı.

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

- `basariliBildir: false` → başarılı sipariş mailleri gitmez (gece raporunda yine görünür).
- `sepetMod: 'kapali' | 'aninda' | 'bekleyen' | 'ikisi'` → sepet bildirimleri.
- `odemeAdimiBekleDk: 15` → "adresini girdi, ödemedi" bildirimi için bekleme (0: kapalı).
- Ücretsiz Gmail hesabı günde ~100 mail gönderebilir; yoğun mağazalarda Telegram kanalını da açın.

## ⚠️ Güvenlik

- **Client Secret'ı asla paylaşmayın** ve bu depoya gerçek değerleri yüklemeyin.
- Telegram bot anahtarınızı ve WhatsApp API anahtarlarınızı gizli tutun.
- WhatsApp için kullanılan CallMeBot kişisel kullanım içindir; müşterilere kampanya / ticari mesaj göndermek için ticari ileti izni (İYS) gerekir.

## Lisans

MIT
