/**
 * ÖDEME BEKÇİSİ — IdeaSoft sonuçlanmamış / hatalı ödeme bildirimi
 * ------------------------------------------------------------------
 * Her 5 dakikada bir IdeaSoft Admin API'den ÖDEME kayıtlarını okur (izin yoksa siparişleri).
 * status = failed (hatalı) veya in_transaction (sonuçlanmamış) olan yeni kayıtları,
 * ayrıca yeni başarılı ödemeleri / siparişleri WhatsApp, Telegram ve/veya e-posta ile bildirir.
 * + SEPET: yeni sepet, "teslimat bilgilerini girdi / ödemeyi tamamlamadı" ve siparişe dönmeden bekleyen sepet bildirimleri.
 * Gerekli API izinleri: Sipariş › Okuma + Ödeme › Okuma (+ sepet için: Aktif Sepet ve Sipariş Öncesi Bilgi okuma).
 * Yalnızca OKUMA yapar; siparişlere dokunmaz.
 *
 * Kurulum adımları KURULUM.md dosyasında.
 */

// ====== 1) AYARLAR: yalnızca bu bölümü doldurun ======
var AYAR = {
  magaza: 'https://MAGAZANIZ.myideasoft.com',  // panel adresiniz (sondaki / olmadan)
  clientId: 'CLIENT_ID',            // Panel › Entegrasyonlar › API › Client ID
  clientSecret: 'CLIENT_SECRET',        // Panel › Entegrasyonlar › API › Client Secret
  redirectUri: 'WEB_UYGULAMASI_EXEC_ADRESI',   // Dağıt › Web uygulaması adresi
  // WhatsApp (CallMeBot, ücretsiz): her numara kendi anahtarını alır → KURULUM: test_whatsapp fonksiyonunun üstündeki açıklama
  whatsapp: [
    // { tel: '+905XXXXXXXXX', key: '123456' },
  ],

  telegramToken: '',       // @BotFather'dan alınan bot anahtarı (boşsa Telegram kapalı)
  telegramChatId: '',      // telegramChatIdBul() çalıştırınca bulunur
  eposta: 'bildirim@ornek.com',   // Bildirim e-postası (virgülle birden fazla yazılabilir)
  hataEposta: 'teknik@ornek.com',   // Yalnızca "Bekçi çalışamıyor" uyarıları
  sonuclanmamisBekleDk: 10, // "in_transaction" kayıtlar için bekleme (müşteri hâlâ 3D ekranında olabilir)
  geriyeSaat: 48,           // Kaç saatlik kayıtlara bakılsın
  basariliBildir: false,     // true: ✅ Başarılı ödeme / 🛒 yeni sipariş maili de gitsin (mail hakkı azalınca önce bunlar atlanır)

  // ---- Sepet bildirimleri (değiştirip kaydetmeniz yeterli) ----
  sepetMod: 'kapali',       // 'aninda' (her yeni sepet) · 'bekleyen' (siparişe dönmeden bekleyen) · 'ikisi' · 'kapali'
  sepetBekleDk: 45,         // sepet kaç dakika hareketsiz kalırsa "bekliyor" bildirimi gitsin
  odemeAdimiBekleDk: 15,    // teslimat bilgilerini girip ödemeyi bu kadar dakika tamamlamazsa 💳 bildirimi (0: kapalı)
  sepetEnAzTutar: 0,        // bu tutarın (TL) altındaki sepetler için bildirim yok
  adresBildir: false,       // "adres girdi" anlık maili yok; müşteri 15 dk içinde ödemezse 💳 bildirimi gider

  kontrolDk: 5              // kaç dakikada bir kontrol (1, 5, 10, 15, 30). Değiştirince zamanlayiciyiGuncelle'yi çalıştırın.
};
// =====================================================

var P = PropertiesService.getScriptProperties();
var TZ = 'Europe/Istanbul';

/* ---------- Kurulum yardımcıları (editörden çalıştırılır) ---------- */

/** 1. AYAR bölümünü kaydeder ve yetki linkini Günlük'e yazar. */
function adim1_ayarlariKaydetVeYetkiLinkiAl() {
  ['magaza', 'clientId', 'clientSecret', 'redirectUri'].forEach(function (k) {
    if (!AYAR[k]) throw new Error('AYAR.' + k + ' boş. Önce doldurun.');
  });
  P.setProperty('ayar', JSON.stringify(AYAR));
  var state = Utilities.getUuid().replace(/-/g, '');
  P.setProperty('state', state);
  var link = AYAR.magaza + '/panel/auth?client_id=' + encodeURIComponent(AYAR.clientId) +
    '&response_type=code&state=' + state + '&redirect_uri=' + encodeURIComponent(AYAR.redirectUri);
  Logger.log('Bu linki, panele giriş yapmış olduğunuz tarayıcıda açın ve izin verin:\n' + link);
  return link;
}

/** 2. Telegram botunuza /start yazdıktan sonra çalıştırın; chat ID'yi Günlük'e yazar. */
function telegramChatIdBul() {
  if (!AYAR.telegramToken) throw new Error('AYAR.telegramToken boş.');
  var r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + AYAR.telegramToken + '/getUpdates').getContentText());
  var ids = {};
  (r.result || []).forEach(function (u) { var c = (u.message || u.channel_post || {}).chat; if (c) ids[c.id] = c.title || c.first_name || ''; });
  Logger.log(Object.keys(ids).length ? 'Bulunan chat ID(ler): ' + JSON.stringify(ids) : 'Bulunamadı. Bota Telegram’dan /start yazıp tekrar çalıştırın.');
}

/** 3. Yetki verildikten sonra çalıştırın: 5 dakikalık zamanlayıcıyı kurar, deneme bildirimi yollar. */
function adim2_bekciyiBaslat() {
  P.setProperty('ayar', JSON.stringify(AYAR));
  if (!P.getProperty('refresh')) throw new Error('Önce yetki linkini açıp izin verin (adim1).');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kontrolEt') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kontrolEt').timeBased().everyMinutes(kontrolAraligi()).create();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'gunlukOzet') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('gunlukOzet').timeBased().atHour(0).nearMinute(5).everyDays(1).inTimezone(TZ).create();   // her gece ~00:05
  // İlk çalıştırmada eski kayıtlar için bildirim yağmasın: mevcutları "görüldü" say
  var mevcut = sorunluSiparisler();
  var gorulen = {}; mevcut.forEach(function (o) { gorulen[anahtar(o)] = Date.now(); });
  P.setProperty('gorulen', JSON.stringify(gorulen));
  bildir('✅ <b>Ödeme Bekçisi çalışıyor</b>\nMağaza: ' + ayar().magaza +
    '\nSon ' + ayar().geriyeSaat + ' saatte ' + mevcut.length + ' sorunlu ödeme kaydı var (bunlar için ayrıca bildirim gönderilmeyecek).' +
    '\nBundan sonra yeni hatalı / sonuçlanmamış ödemeler anında buraya düşecek.');
  Logger.log('Bekçi başlatıldı. Mevcut sorunlu kayıt: ' + mevcut.length);
}

/** Bekçiyi durdurur. */
function bekciyiDurdur() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  Logger.log('Tüm zamanlayıcılar silindi.');
}

/** Bağlantıyı denemek için: son 5 siparişin durumlarını Günlük'e yazar. */
function test_sonSiparisler() {
  var r = api('/admin-api/orders', { sort: '-id', limit: 5 });
  (r || []).forEach(function (o) { Logger.log([o.id, o.transactionId, o.status, o.paymentStatus, o.paymentTypeName, o.finalAmount, o.createdAt].join(' | ')); });
}

/* ---------- OAuth dönüşü (Web uygulaması) ---------- */

function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.error) return sayfa('Yetki verilmedi', q.error_description || q.error);
  if (!q.code) return sayfa('Ödeme Bekçisi', 'Bu adres IdeaSoft yetki dönüşü içindir.');
  if (q.state !== P.getProperty('state')) return sayfa('Hata', 'Güvenlik kodu (state) eşleşmedi. Yetki linkini editörden yeniden alın.');
  var a = ayar();
  var res = UrlFetchApp.fetch(a.magaza + '/oauth/v2/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'authorization_code', client_id: a.clientId, client_secret: a.clientSecret, code: q.code, redirect_uri: a.redirectUri }
  });
  if (res.getResponseCode() !== 200) return sayfa('Token alınamadı', res.getContentText().slice(0, 300));
  tokenKaydet(JSON.parse(res.getContentText()));
  P.deleteProperty('state');
  return sayfa('Bağlantı tamam ✅', 'IdeaSoft bağlantısı kuruldu. Script editörüne dönüp adim2_bekciyiBaslat fonksiyonunu çalıştırın.');
}

function sayfa(baslik, metin) {
  return HtmlService.createHtmlOutput('<div style="font-family:system-ui,Arial;max-width:520px;margin:60px auto;padding:24px;border:1px solid #e3e3e3;border-radius:10px"><h2 style="color:#1e3262;margin-top:0">' +
    esc(baslik) + '</h2><p>' + esc(metin) + '</p></div>').setTitle('Ödeme Bekçisi');
}

/* ---------- Token yönetimi ---------- */

/** Kayıtlı ayarlar + dosyadaki AYAR (dosyada dolu olan değer her zaman geçerli; WhatsApp/e-posta değişikliği hemen etkili olur). */
function ayar() {
  var s = P.getProperty('ayar'), o = s ? JSON.parse(s) : {};
  Object.keys(AYAR).forEach(function (k) { var v = AYAR[k]; if (v !== '' && v != null && !(Array.isArray(v) && !v.length)) o[k] = v; });
  return o;
}

function tokenKaydet(t) {
  P.setProperty('access', t.access_token);
  if (t.refresh_token) P.setProperty('refresh', t.refresh_token);  // her yenilemede değişir
  P.setProperty('accessBitis', String(Date.now() + ((t.expires_in || 86400) - 600) * 1000));
  P.setProperty('refreshZamani', String(Date.now()));
}

function accessToken() {
  if (P.getProperty('access') && Date.now() < +P.getProperty('accessBitis')) return P.getProperty('access');
  var a = ayar(), rt = P.getProperty('refresh');
  if (!rt) throw new Error('YETKI_YOK');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (P.getProperty('refresh') !== rt && Date.now() < +P.getProperty('accessBitis')) return P.getProperty('access');
    var res = UrlFetchApp.fetch(a.magaza + '/oauth/v2/token', {
      method: 'post', muteHttpExceptions: true,
      payload: { grant_type: 'refresh_token', client_id: a.clientId, client_secret: a.clientSecret, refresh_token: rt }
    });
    if (res.getResponseCode() !== 200) throw new Error('YETKI_YOK: ' + res.getContentText().slice(0, 200));
    tokenKaydet(JSON.parse(res.getContentText()));
    return P.getProperty('access');
  } finally { lock.releaseLock(); }
}

function api(yol, params) {
  var a = ayar();
  var qs = Object.keys(params || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
  for (var deneme = 0; deneme < 3; deneme++) {
    var res = UrlFetchApp.fetch(a.magaza + yol + (qs ? '?' + qs : ''), {
      headers: { Authorization: 'Bearer ' + accessToken(), Accept: 'application/json' }, muteHttpExceptions: true
    });
    var kod = res.getResponseCode();
    if (kod === 200) return JSON.parse(res.getContentText());
    if (kod === 401) { P.deleteProperty('accessBitis'); continue; }       // token yenile, tekrar dene
    if (kod === 429) { Utilities.sleep(3000 * (deneme + 1)); continue; }   // hız sınırı
    if (kod === 403) throw new Error('IZIN_YOK: ' + yol + ' için okuma izni yok (Sipariş / Ödeme izinlerini ve adim1 yetkisini kontrol edin).');
    throw new Error('API ' + kod + ': ' + res.getContentText().slice(0, 200));
  }
  throw new Error('API yanıt vermedi.');
}

/* ---------- Asıl iş ---------- */

/** Hatalı / sonuçlanmamış kayıtlar. Asıl kaynak: ödeme kayıtları (başarısız ödemeler sipariş listesine düşmez). */
function sorunluSiparisler() {
  var sinir = Date.now() - ayar().geriyeSaat * 3600 * 1000, out = [];
  ['failed', 'in_transaction'].forEach(function (ps) {
    var liste, kaynak = 'p';
    try { liste = api('/admin-api/payments', { status: ps, sort: '-id', limit: 50 }) || []; }
    catch (e) { if (!/IZIN_YOK/.test(e.message)) throw e; kaynak = 'o'; liste = api('/admin-api/orders', { paymentStatus: ps, sort: '-id', limit: 50 }) || []; }
    liste.forEach(function (x) {
      var o = kaynak === 'p' ? odemeyiCevir(x) : x;
      if (o.paymentStatus && o.paymentStatus !== ps) return;   // filtre yok sayılırsa güvenlik
      o.paymentStatus = ps;
      var t = tarih(o.createdAt);
      if (!t || t.getTime() >= sinir) out.push(o);
    });
  });
  return out;
}

/** Ödeme kaydını sipariş biçimine çevirir (mesaj() ikisini de aynı şekilde yazar). */
function odemeyiCevir(x) {
  return {
    id: 'p' + x.id, transactionId: x.transactionId || x.id, paymentStatus: x.status,
    customerFirstname: x.memberFirstname || x.cardHolderName, customerSurname: x.memberSurname,
    customerPhone: x.memberPhone, customerEmail: x.memberEmail, finalAmount: x.finalAmount || x.amount,
    paymentTypeName: [x.paymentTypeName, x.bankName || x.paymentGatewayName].filter(Boolean).join(' · '),
    hata: x.errorMessage, createdAt: x.createdAt
  };
}

function anahtar(o) { return o.id + ':' + o.paymentStatus; }

function kontrolEt() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    var gorulen = JSON.parse(P.getProperty('gorulen') || '{}'), simdi = Date.now(), yeni = 0;
    var bekle = ayar().sonuclanmamisBekleDk * 60000;
    sorunluSiparisler().forEach(function (o) {
      var k = anahtar(o); if (gorulen[k]) return;
      var t = tarih(o.createdAt);
      // Sonuçlanmamış ödemede müşteri hâlâ 3D ekranında olabilir: biraz bekle
      if (o.paymentStatus === 'in_transaction' && t && simdi - t.getTime() < bekle) return;
      bildir(mesaj(o)); gorulen[k] = simdi; yeni++;
    });
    // 7 günden eski kayıtları unut (depolama şişmesin)
    Object.keys(gorulen).forEach(function (k) { if (simdi - gorulen[k] > 7 * 864e5) delete gorulen[k]; });
    basariliKontrol(gorulen);
    P.setProperty('gorulen', JSON.stringify(gorulen));
    try { adresKontrol(); } catch (e4) { if (/YETKI_YOK/.test(String(e4.message))) throw e4; Logger.log('Adres kontrolü hatası: ' + e4.message); }
    try { sepetKontrol(); } catch (e3) { if (/YETKI_YOK/.test(String(e3.message))) throw e3; Logger.log('Sepet kontrolü hatası: ' + e3.message); }   // sepet hatası ödeme bildirimlerini durdurmasın
    P.deleteProperty('hataBildirildi');
    if (yeni) Logger.log(yeni + ' yeni bildirim gönderildi.');
  } catch (err) {
    var m = String(err && err.message || err);
    Logger.log('HATA: ' + m);
    // Aynı hatayı her 5 dakikada bir göndermemek için günde bir kez haber ver
    var son = +P.getProperty('hataBildirildi') || 0;
    if (Date.now() - son > 864e5) {
      P.setProperty('hataBildirildi', String(Date.now()));
      hataMaili(m);
      bildir('⚠️ <b>Ödeme Bekçisi çalışamıyor</b>\n' + esc(m) +
        (/YETKI_YOK/.test(m) ? '\nIdeaSoft bağlantısının yenilenmesi gerekiyor: script editöründe adim1 fonksiyonunu çalıştırıp çıkan linkten tekrar izin verin.' : ''));
    }
  } finally { lock.releaseLock(); }
}

function mesaj(o) {
  var hatali = o.paymentStatus === 'failed';
  var ad = [o.customerFirstname, o.customerSurname].filter(Boolean).join(' ') || '-';
  var tel = o.customerPhone || o.shippingMobilePhoneNumber || '';
  var telTemiz = String(tel).replace(/\D/g, '').replace(/^0/, '90');
  return (hatali ? '❌ <b>HATALI ÖDEME</b>' : '⏳ <b>SONUÇLANMAMIŞ ÖDEME</b>') +
    '\nSipariş: <b>' + esc(o.transactionId || o.id) + '</b>' +
    '\nMüşteri: ' + esc(ad) +
    (tel ? '\nTelefon: ' + esc(tel) : '') +
    (o.customerEmail ? '\nE-posta: ' + esc(o.customerEmail) : '') +
    '\nTutar: <b>' + para(o.finalAmount) + '</b>' +
    (o.paymentTypeName ? '\nÖdeme: ' + esc(o.paymentTypeName) : '') +
    (o.hata ? '\nHata: ' + esc(o.hata) : '') +
    '\nZaman: ' + (tarih(o.createdAt) ? Utilities.formatDate(tarih(o.createdAt), TZ, 'dd.MM.yyyy HH:mm') : '-') +
    (hatali ? '\n\n👉 Müşteriyi arayıp ödemeyi tamamlamasına yardım edebilirsiniz.'
            : '\n\n👉 Bankadan tutarın geçip geçmediğini kontrol edin; geçtiyse panelde siparişi Taşı ile normal siparişlere aktarın.') +
    (telTemiz.length >= 11 ? '\n<a href="https://wa.me/' + telTemiz + '">WhatsApp\'tan yaz</a>' : '') +
    '\n<a href="' + ayar().magaza + '/panel">Panele git</a>';
}

/** Her gece ~00:05: biten günün raporu (başarılı / onay bekleyen / hatalı / sonuçlanmamış). Kayıt olmasa da gönderilir. */
function gunlukOzet(hedefGun) {
  try {
    var simdi = new Date();
    // Gece yarısından sonra çalışınca dünü, öğleden sonra elle çalıştırılınca bugünü raporlar
    var hedef = hedefGun instanceof Date ? hedefGun : new Date(simdi.getTime() - (+Utilities.formatDate(simdi, TZ, 'H') < 12 ? 864e5 : 0));
    var gun = Utilities.formatDate(hedef, TZ, 'yyyy-MM-dd');
    var sip = gunKayitlari('/admin-api/orders', {}, gun);
    var onayli = [], bekleyen = [], hatali = [], yarim = [];
    sip.forEach(function (o) {
      var ps = String(o.paymentStatus || '');
      if (ps === 'failed') hatali.push(o);
      else if (ps === 'in_transaction') yarim.push(o);
      else if (/cancel|deleted|refund/i.test(ps)) return;
      else if (/approved|success|paid|fulfilled|complete/i.test(ps)) onayli.push(o);
      else bekleyen.push(o);                                   // Havale/EFT, kapıda ödeme vb.
    });
    try {                                                      // başarısız ödemeler sipariş listesine düşmez: ödeme kayıtlarından say
      hatali = gunKayitlari('/admin-api/payments', { status: 'failed' }, gun).map(odemeyiCevir);
      yarim = gunKayitlari('/admin-api/payments', { status: 'in_transaction' }, gun).map(odemeyiCevir);
    } catch (e) { if (!/IZIN_YOK/.test(e.message)) throw e; }
    var top = function (l) { return l.reduce(function (t, o) { return t + (+o.finalAmount || 0); }, 0); };
    var deneme = onayli.length + bekleyen.length + hatali.length + yarim.length;
    var oran = deneme ? Math.round((onayli.length + bekleyen.length) / deneme * 100) : 0;
    var kurtar = hatali.concat(yarim);
    var satir = function (o) {
      var ad = [o.customerFirstname, o.customerSurname].filter(Boolean).join(' ') || '-';
      var tel = o.customerPhone || o.shippingMobilePhoneNumber || '';
      return '• ' + esc(ad) + ' · ' + para(o.finalAmount) + (tel ? ' · ' + esc(tel) : '') + (o.hata ? ' · ' + esc(o.hata) : '');
    };
    bildir('📊 <b>GÜNLÜK SİPARİŞ RAPORU</b> · ' + Utilities.formatDate(hedef, TZ, 'dd.MM.yyyy') +
      '\n\n✅ Başarılı sipariş: <b>' + onayli.length + '</b> · ' + para(top(onayli)) +
      '\n🕓 Onay bekleyen (Havale/EFT vb.): <b>' + bekleyen.length + '</b> · ' + para(top(bekleyen)) +
      '\n❌ Hatalı ödeme: <b>' + hatali.length + '</b> · ' + para(top(hatali)) +
      '\n⏳ Sonuçlanmamış ödeme: <b>' + yarim.length + '</b> · ' + para(top(yarim)) +
      sepetRaporSatiri(gun) +
      '\n\n💰 Günün cirosu: <b>' + para(top(onayli) + top(bekleyen)) + '</b>' +
      (onayli.length ? '\n🛒 Ortalama sepet: ' + para(top(onayli) / onayli.length) : '') +
      (deneme ? '\n📈 Ödeme başarı oranı: %' + oran : '') +
      (kurtar.length ? '\n💸 Kurtarılabilir tutar: <b>' + para(top(kurtar)) + '</b>\n\nAranacak müşteriler:\n' + kurtar.slice(0, 8).map(satir).join('\n') + (kurtar.length > 8 ? '\n… +' + (kurtar.length - 8) + ' kayıt' : '') : '') +
      (deneme ? '' : '\n\nBugün sipariş veya ödeme denemesi olmadı.') +
      '\n\n<a href="' + ayar().magaza + '/panel">Panele git</a>');
    Logger.log('Günlük rapor gönderildi: ' + gun + ' (' + deneme + ' kayıt)');
  } catch (e) { Logger.log('Rapor hatası: ' + e); hataMaili('Günlük rapor gönderilemedi: ' + e); }
}

/** Bir günün kayıtlarını sayfa sayfa toplar (en yeniden geriye, o günden eskiye inince durur). */
function gunKayitlari(yol, filtre, gun) {
  var out = [];
  for (var sayfa = 1; sayfa <= 10; sayfa++) {
    var q = { sort: '-id', limit: 100, page: sayfa }; Object.keys(filtre).forEach(function (k) { q[k] = filtre[k]; });
    var liste = api(yol, q) || [], eski = false;
    liste.forEach(function (x) {
      var t = tarih(x.createdAt); if (!t) return;
      var g = Utilities.formatDate(t, TZ, 'yyyy-MM-dd');
      if (g === gun) out.push(x); else if (g < gun) eski = true;
    });
    if (liste.length < 100 || eski) break;
  }
  return out;
}

/** Günlük rapor saatini gece 00:05 yapar (adim2'yi tekrar çalıştırmadan). */
function raporSaatiniKur() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'gunlukOzet') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('gunlukOzet').timeBased().atHour(0).nearMinute(5).everyDays(1).inTimezone(TZ).create();
  Logger.log('Günlük rapor her gece ~00:05 gönderilecek ✅');
}

/** TEST: Bugünün raporunu hemen gönderir. */
function test_gunlukRapor() { gunlukOzet(new Date()); }

/* ---------- Bildirim kanalları ---------- */

function bildir(html) {
  var a = ayar(), gitti = false;
  var sat = html.split('\n'); sat[0] += ' · ' + String(a.magaza).replace(/^https?:\/\//, '').replace('.myideasoft.com', ''); html = sat.join('\n');
  if (a.telegramToken && a.telegramChatId) {
    var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + a.telegramToken + '/sendMessage', {
      method: 'post', muteHttpExceptions: true,
      payload: { chat_id: a.telegramChatId, text: html, parse_mode: 'HTML', disable_web_page_preview: 'true' }
    });
    gitti = r.getResponseCode() === 200 || gitti;
    if (!gitti) Logger.log('Telegram hatası: ' + r.getContentText().slice(0, 200));
  }
  var wa = (a.whatsapp || []).filter(function (w) { return w && w.tel && w.key; });
  if (wa.length) {
    var metin = whatsappMetni(html);
    wa.forEach(function (w) { if (whatsappGonder(w, metin)) gitti = true; });
  }
  if (a.eposta) {
    var duz = html.replace(/<a href="([^"]+)">([^<]+)<\/a>/g, '$2: $1').replace(/<[^>]+>/g, '');
    if (kotaVar(html)) MailApp.sendEmail({ to: a.eposta, name: 'IdeaSoft · Ödeme Bekçisi', subject: duz.split('\n')[0].replace(/[^\wçğıöşüÇĞİÖŞÜ .,:·-]/g, '').replace(/\s+/g, ' ').trim() || 'Ödeme Bekçisi', body: duz, htmlBody: html.replace(/\n/g, '<br>') });
    gitti = true;
  }
  if (!gitti) Logger.log('Bildirim kanalı yok (Telegram veya e-posta ayarlayın):\n' + html);
}

/** HTML bildirimi WhatsApp biçimine çevirir (*kalın*, linkler açık adres). */
function whatsappMetni(html) {
  return html.replace(/<a href="([^"]+)">([^<]+)<\/a>/g, '$2: $1').replace(/<\/?b>/g, '*').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function whatsappGonder(w, metin) {
  var tel = String(w.tel).replace(/[^\d+]/g, ''); if (tel.charAt(0) !== '+') tel = '+' + tel.replace(/^0/, '90');
  var r = UrlFetchApp.fetch('https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(tel) +
    '&text=' + encodeURIComponent(metin.slice(0, 1500)) + '&apikey=' + encodeURIComponent(w.key), { muteHttpExceptions: true });
  var cevap = r.getContentText();
  var ok = r.getResponseCode() === 200 && !/error|invalid|not allowed|wait/i.test(cevap.replace(/<[^>]+>/g, ' ').slice(0, 400));
  if (!ok) Logger.log('WhatsApp gönderilemedi (' + tel + '): ' + cevap.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
  return ok;
}

/* ---------- Küçük yardımcılar ---------- */

function tarih(s) { if (!s) return null; var d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? null : d; }
function para(n) { var x = +n || 0; return x.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' TL'; }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/** TEST: Bekçi aktif mi? Zamanlayıcı, bağlantı ve bildirim ayarlarını kontrol eder. */
function test_durum() {
  var a = ayar();
  var tr = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  Logger.log('Mağaza: ' + a.magaza);
  Logger.log('Kontrol (' + kontrolAraligi() + ' dk): ' + (tr.indexOf('kontrolEt') >= 0 ? 'AKTİF ✅' : 'KAPALI ❌ → adim2_bekciyiBaslat çalıştırın'));
  Logger.log('Sepet bildirimi: ' + (AYAR.sepetMod || 'ikisi') + (P.getProperty('sepetIzinYok') ? ' · İZİN YOK ❌ (Aktif Sepet okuma izni + adim1)' : P.getProperty('sepetBaslangic') ? ' · ÇALIŞIYOR ✅' : ' · ilk kontrol bekleniyor'));
  Logger.log('Günlük özet: ' + (tr.indexOf('gunlukOzet') >= 0 ? 'AKTİF ✅' : 'KAPALI ❌'));
  var kanal = [(a.whatsapp || []).length ? 'WhatsApp → ' + a.whatsapp.map(function (w) { return w.tel; }).join(', ') : '', a.eposta ? 'e-posta → ' + a.eposta : '', a.telegramToken && a.telegramChatId ? 'Telegram' : ''].filter(String).join(' + ');
  Logger.log('Bildirim kanalı: ' + (kanal || 'YOK ❌'));
  Logger.log('Bugün kalan mail hakkı: ' + MailApp.getRemainingDailyQuota());
  var rz = +P.getProperty('refreshZamani') || 0;
  Logger.log('Son token yenileme: ' + (rz ? Utilities.formatDate(new Date(rz), TZ, 'dd.MM.yyyy HH:mm') : 'hiç'));
  try {
    var r = api('/admin-api/orders', { sort: '-id', limit: 1 });
    Logger.log('IdeaSoft bağlantısı: ÇALIŞIYOR ✅ (son sipariş #' + (r && r[0] ? r[0].id : '-') + ')');
    var s = sorunluSiparisler();
    Logger.log('Son ' + a.geriyeSaat + ' saatte sorunlu ödeme: ' + s.length);
    s.forEach(function (o) { Logger.log('  #' + o.id + ' | ' + o.paymentStatus + ' | ' + para(o.finalAmount) + ' | ' + o.createdAt); });
  } catch (e) {
    Logger.log('IdeaSoft bağlantısı: HATA ❌ ' + e.message + (/YETKI_YOK/.test(e.message) ? ' → adim1 ile linki alıp yeniden izin verin' : ''));
  }
}

/** TEST: Örnek bir "hatalı ödeme" bildirimi gönderir (gerçek sipariş değildir). */
function test_ornekBildirim() {
  bildir('🧪 <b>TEST</b> (gerçek sipariş değil)\n\n' + mesaj({
    id: 0, transactionId: 'TEST-123', paymentStatus: 'failed', customerFirstname: 'Deneme', customerSurname: 'Müşteri',
    finalAmount: 1250, paymentTypeName: 'Kredi Kartı', createdAt: Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss")
  }));
  Logger.log('Test bildirimi gönderildi; e-postanı kontrol et.');
}

/* ---------- Başarılı ödeme / yeni sipariş bildirimi ---------- */
function basariliKontrol(gorulen) {
  if (ayar().basariliBildir === false) return;
  var liste = api('/admin-api/orders', { sort: '-id', limit: 30 }) || [];
  var ilk = !P.getProperty('basariliBasladi');           // ilk turda eski siparişler için bildirim yağmasın
  var sinir = Date.now() - ayar().geriyeSaat * 3600 * 1000;
  liste.forEach(function (o) {
    if (o.paymentStatus === 'failed' || o.paymentStatus === 'in_transaction') return;   // bunlar ayrı bildiriliyor
    var t = tarih(o.createdAt); if (t && t.getTime() < sinir) return;
    var k = o.id + ':ok'; if (gorulen[k]) return;
    if (!ilk) { try { o._sepet = sepetSiparisEslestir(o); } catch (e) {} bildir(mesajBasarili(o)); }
    gorulen[k] = Date.now();
  });
  if (ilk) P.setProperty('basariliBasladi', '1');
}

function mesajBasarili(o) {
  var ps = String(o.paymentStatus || ''), onayli = /approved|success|paid|fulfilled|complete/i.test(ps);
  var ad = [o.customerFirstname, o.customerSurname].filter(Boolean).join(' ') || '-';
  return (onayli ? '✅ <b>BAŞARILI ÖDEME</b>' : '🛒 <b>YENİ SİPARİŞ</b>') +
    '\nSipariş: <b>' + esc(o.transactionId || o.id) + '</b>' +
    '\nMüşteri: ' + esc(ad) +
    '\nTutar: <b>' + para(o.finalAmount) + '</b>' +
    (o.paymentTypeName ? '\nÖdeme: ' + esc(o.paymentTypeName) : '') +
    (onayli ? '' : '\nÖdeme durumu: ' + esc(ps || '-')) +
    (o._sepet ? '\n🛒 Sepetten / adresten siparişe döndü (' + o._sepet.dk + ' dk)' +
      (o._sepet.uyarildi === 'odeme' ? '\n✅ <b>Daha önce "ödemeyi tamamlamadı" diye bildirilen müşteri siparişini tamamladı.</b>' :
       o._sepet.uyarildi === 'bekle' ? '\n✅ <b>Daha önce "sepet bekliyor" diye bildirilen müşteri siparişini tamamladı.</b>' : '') : '') +
    '\nZaman: ' + (tarih(o.createdAt) ? Utilities.formatDate(tarih(o.createdAt), TZ, 'dd.MM.yyyy HH:mm') : '-') +
    '\n<a href="' + ayar().magaza + '/panel">Panele git</a>';
}

/** TEST: Son 10 ödeme kaydını (başarılı / hatalı / yarım) listeler. */
function test_odemeler() {
  try {
    var r = api('/admin-api/payments', { sort: '-id', limit: 10 }) || [];
    Logger.log('Son ' + r.length + ' ödeme kaydı:');
    r.forEach(function (x) { Logger.log('#' + x.id + ' | ' + x.status + ' | ' + para(x.finalAmount || x.amount) + ' | ' + (x.errorMessage || '-') + ' | ' + x.createdAt); });
  } catch (e) { Logger.log('Ödeme kayıtları okunamadı: ' + e.message + (/IZIN_YOK/.test(e.message) ? ' → Panel › API › İzin Yönetimi › Ödeme: Okuma açın, sonra adim1 ile yeniden izin verin.' : '')); }
}

/** TEST: En son siparişi "başarılı ödeme" bildirimi olarak gönderir. */
function test_sonSiparisBildir() {
  var r = api('/admin-api/orders', { sort: '-id', limit: 1 });
  if (!r || !r[0]) { Logger.log('Sipariş bulunamadı.'); return; }
  bildir('🧪 TEST · ' + mesajBasarili(r[0]));
  Logger.log('Gönderildi: #' + r[0].id + ' | ' + r[0].paymentStatus);
}

/** TEST: WhatsApp'a deneme mesajı gönderir.
 *  KURULUM (numara başına 1 dakika):
 *   1) Telefonuna CallMeBot'un WhatsApp numarasını kaydet (güncel numara: callmebot.com/blog/free-api-whatsapp-messages).
 *   2) O numaraya WhatsApp'tan şunu yaz:  I allow callmebot to send me messages
 *   3) Gelen cevaptaki APIKEY'i AYAR.whatsapp listesine ekle:  { tel: '+905XXXXXXXXX', key: 'APIKEY' }
 *   4) Kaydet → bu fonksiyonu çalıştır. */
function test_whatsapp() {
  var wa = (ayar().whatsapp || []).filter(function (w) { return w && w.tel && w.key; });
  if (!wa.length) { Logger.log('AYAR.whatsapp listesi boş. Önce { tel, key } ekleyin.'); return; }
  var metin = whatsappMetni('🧪 <b>Ödeme Bekçisi WhatsApp testi</b>\nMağaza: ' + ayar().magaza + '\nBu mesajı görüyorsan anlık bildirimler WhatsApp\'a gelecek ✅');
  wa.forEach(function (w) { Logger.log(w.tel + ' → ' + (whatsappGonder(w, metin) ? 'GÖNDERİLDİ ✅' : 'HATA ❌ (yukarıdaki mesaja bakın)')); });
}






/** TEST: Son 5 ödeme kaydını ham haliyle gösterir (durum adlarını görmek için). */
function test_odemeHam() {
  try {
    var r = api('/admin-api/payments', { sort: '-id', limit: 5 }) || [];
    Logger.log('Ödeme kaydı sayısı: ' + r.length);
    r.forEach(function (x) { Logger.log(JSON.stringify({ id: x.id, status: x.status, tutar: x.finalAmount || x.amount, hata: x.errorMessage, tarih: x.createdAt, alanlar: Object.keys(x).join(',') })); });
  } catch (e) { Logger.log('OKUNAMADI: ' + e.message); }
}

/* =====================================================================
 * SEPET BİLDİRİMLERİ (yeni sepet · ödemede bıraktı · siparişe dönmeden bekleyen)
 *   Sepetler: GET /admin-api/active_carts (IdeaSoft OAuth kapsamı: active_cart_read)
 *             Ürünler için GET /admin-api/carts/{id} (bildirim giden sepetlerde, turda en fazla 3)
 *   Teslimat bilgileri: GET /admin-api/pre_order_infos/{id} — müşteri teslimat adımını geçince oluşur
 *             (üye olmayan müşterinin de adı, e-postası, telefonu ve ili). TC kimlik no bildirimlere yazılmaz.
 *   Kayıtlar Script Properties'te sepet başına ayrı anahtarda tutulur (c_<sepetId>),
 *   3 günden eski kapanmış ve 7 günden eski tüm sepet kayıtları otomatik silinir.
 *   İlk çalışmada mevcut sepetler "görüldü" sayılır (bildirim yağmaz).
 *   Yeni sipariş bildirimi mevcut basariliKontrol'de; sepetle eşleşirse "sepetten siparişe döndü" notu eklenir.
 * ===================================================================== */

var SEPET_SAYFA = 100, SEPET_MAX_SAYFA = 3, SEPET_DETAY_MAX = 3, SEPET_LISTE_MAX = 8;

function sepetKontrol() {
  var mod = AYAR.sepetMod || 'ikisi';
  if (mod === 'kapali') return;
  var izinYok = +P.getProperty('sepetIzinYok') || 0;
  if (izinYok && Date.now() - izinYok < 6 * 3600e3) return;          // izin yoksa 6 saatte bir yeniden dene
  var gorulen = {}, tam = true;
  try {
    for (var sayfa = 1; sayfa <= SEPET_MAX_SAYFA; sayfa++) {
      var l = api('/admin-api/active_carts', { limit: SEPET_SAYFA, page: sayfa }) || [];
      l.forEach(function (x) { var id = +((x && x.cart && x.cart.id) || (x && x.id) || 0); if (id) gorulen[id] = x; });
      if (l.length < SEPET_SAYFA) break;
      if (sayfa === SEPET_MAX_SAYFA) tam = false;
    }
  } catch (e) {
    if (/IZIN_YOK/.test(String(e.message))) {
      if (!izinYok) bildir('⚠️ <b>Sepet bildirimleri çalışmıyor</b>\nIdeaSoft API izinlerinde aktif sepet okuma izni yok. Panel › Entegrasyonlar › API › İzin Yönetimi\'nden sepet okuma iznini ekleyin, sonra editörde adim1 fonksiyonunu çalıştırıp çıkan linkten yeniden izin verin.');
      P.setProperty('sepetIzinYok', String(Date.now()));
      return;
    }
    throw e;
  }
  P.deleteProperty('sepetIzinYok');

  var simdi = Date.now(), ilk = !P.getProperty('sepetBaslangic');
  var kayit = sepetKayitlari(), yaz = {}, sil = [];
  var min = +AYAR.sepetEnAzTutar || 0, bekleMs = Math.max(10, +AYAR.sepetBekleDk || 45) * 60000;
  var aninda = mod === 'aninda' || mod === 'ikisi', bekle = mod === 'bekleyen' || mod === 'ikisi';
  var aktif = [];

  Object.keys(gorulen).forEach(function (k) {
    var x = gorulen[k], id = +k, t = +x.priceWithTax || 0, m = sepetMusteri(x), r = kayit[id];
    if (!r) r = { f: simdi, a: simdi, t: t, nn: ilk ? 1 : 0, nw: ilk ? 1 : 0, b: ilk ? 1 : 0 };   // b: kurulumda zaten açıktı (raporda sayılmaz)
    else {
      if (r.g) { r.g = 0; r.a = simdi; if (!ilk) r.nw = 0; }           // kapanan sepet yeniden açıldı
      if (Math.abs(t - (+r.t || 0)) > 0.004) { r.t = t; r.a = simdi; if (!ilk) r.nw = 0; }   // ürün eklendi/çıkarıldı: bekleme baştan
    }
    r.n = m.ad || r.n || ''; r.e = m.eposta ? m.eposta.toLowerCase() : (r.e || ''); r.s = sepetAsama(x.state);   // ziyaretçide e-posta teslimat bilgisinden gelir, silinmesin
    var pid = +((x.preOrderInfo && x.preOrderInfo.id) || 0);             // teslimat adımı geçildi
    if (pid && !r.p) { r.p = pid; r.pa = simdi; }
    if (r.p && !r.e) { var po = poOku(r.p); if (po && po.e) { r.e = po.e; if (!r.n) r.n = po.n; } }   // misafir: e-posta adres kaydından
    yaz['c_' + id] = r;
    aktif.push({ id: id, x: x, r: r });
  });
  if (tam) Object.keys(kayit).forEach(function (k) {                    // listeden düşen: siparişe döndü ya da silindi
    var r = kayit[k];
    if (!gorulen[k] && !r.g) { r.g = simdi; yaz['c_' + k] = r; }
  });
  Object.keys(kayit).forEach(function (k) {                             // temizlik
    var r = kayit[k];
    if ((r.g && simdi - r.g > 3 * 864e5) || simdi - r.f > 7 * 864e5) { sil.push('c_' + k); delete yaz['c_' + k]; }
  });

  if (!ilk) {
    var yeni = aninda ? aktif.filter(function (c) { return !c.r.nn && c.r.t >= min && c.r.t > 0 && simdi - c.r.f < 3600e3; }) : [];
    var bekleyen = bekle ? aktif.filter(function (c) { return !c.r.nw && !c.r.np && c.r.t >= min && c.r.t > 0 && simdi - c.r.a >= bekleMs; }) : [];
    var odemeMs = (+AYAR.odemeAdimiBekleDk || 0) * 60000;
    var odemede = odemeMs ? aktif.filter(function (c) { return c.r.p && !c.r.np && !c.r.nw && c.r.t >= min && c.r.t > 0 && simdi - Math.max(c.r.pa || 0, c.r.a || 0) >= odemeMs; }) : [];
    odemede = odemede.filter(function (c) { var po = poOku(c.r.p); if (po && po.np) { c.r.np = 1; c.r.nw = 1; return false; } return true; });
    if (odemede.length) { sepetBildir(odemede, 'odeme', simdi); odemede.forEach(function (c) { c.r.np = 1; c.r.nw = 1; var po = poOku(c.r.p); if (po) { po.np = 1; poYaz(c.r.p, po); } }); }
    if (yeni.length) { sepetBildir(yeni, 'yeni', simdi); yeni.forEach(function (c) { c.r.nn = 1; }); }
    if (bekleyen.length) { sepetBildir(bekleyen, 'bekle', simdi); bekleyen.forEach(function (c) { c.r.nw = 1; c.r.nw0 = 1; }); }
  }
  var out = {}; Object.keys(yaz).forEach(function (k) { out[k] = JSON.stringify(yaz[k]); });
  if (Object.keys(out).length) P.setProperties(out);
  sil.forEach(function (k) { P.deleteProperty(k); });
  if (ilk) { P.setProperty('sepetBaslangic', String(simdi)); Logger.log('Sepet bekçisi başladı: ' + aktif.length + ' mevcut sepet "görüldü" sayıldı.'); }
}

function sepetKayitlari() {
  var tum = P.getProperties(), out = {};
  Object.keys(tum).forEach(function (k) { if (k.indexOf('c_') === 0) { try { out[k.slice(2)] = JSON.parse(tum[k]); } catch (e) {} } });
  return out;
}

function sepetMusteri(x, d, pre) {
  var m = (d && d.member) || (x && x.member) || {}, o = pre || {};
  var ad = [(x && x.customerFirstname) || m.firstname || o.customerFirstname || o.shippingFirstname, (x && x.customerSurname) || m.surname || o.customerSurname || o.shippingSurname].filter(Boolean).join(' ');
  var evet = function (v) { return v === true || v === 1 || v === '1'; };
  return {
    ad: ad, eposta: String((x && x.customerEmail) || m.email || o.customerEmail || ''),
    tel: m.mobilePhoneNumber || m.phoneNumber || o.shippingMobilePhoneNumber || o.shippingPhoneNumber || o.billingMobilePhoneNumber || '',
    il: [o.shippingTown, o.shippingLocationName].filter(Boolean).join(' / '),
    izin: (m.allowedToSms != null || m.allowedToCampaigns != null) ? (evet(m.allowedToSms) || evet(m.allowedToCampaigns)) : null,
    uye: !!m.id
  };
}
function sepetAsama(v) {
  if (v == null || v === '') return '';
  var k = String(v).toLowerCase();
  return { cart: 'Sepet', basket: 'Sepet', address: 'Adres', shipping: 'Kargo', payment: 'Ödeme', checkout: 'Ödeme adımı' }[k] || String(v).slice(0, 40);
}
function sepetUrunler(d) {
  var items = (d && d.items) || [];
  var out = items.slice(0, 6).map(function (it) {
    var p = it.product || {};
    var ad = it.productName || p.fullName || p.name || it.name || ('Ürün #' + (p.id || it.id || '?'));
    var q = +(it.quantity || it.amount || it.productQuantity || 1);
    return esc(String(ad).slice(0, 80)) + (q > 1 ? ' ×' + q : '');
  });
  if (items.length > 6) out.push('+' + (items.length - 6) + ' ürün daha');
  return out;
}

function sepetBildir(liste, tur, simdi) {
  liste.sort(function (a, b) { return b.r.t - a.r.t; });
  var gos = liste.slice(0, SEPET_LISTE_MAX), detayOk = true;
  gos.slice(0, SEPET_DETAY_MAX).forEach(function (c) {
    if (!detayOk) return;
    try { c.d = api('/admin-api/carts/' + c.id, {}); } catch (e) { detayOk = false; Logger.log('Sepet detayı alınamadı: ' + e.message); }
  });
  var preOk = true;
  gos.slice(0, SEPET_DETAY_MAX).forEach(function (c) {                   // teslimat adımında girilen ad / telefon / il
    if (!preOk || !c.r.p) return;
    try { c.pre = api('/admin-api/pre_order_infos/' + c.r.p, {}); } catch (e) { preOk = false; Logger.log('Teslimat bilgisi alınamadı: ' + e.message); }
    if (c.pre && !c.r.e && c.pre.customerEmail) c.r.e = String(c.pre.customerEmail).toLowerCase();   // ziyaretçi: siparişle eşleşsin
  });
  var yeni = tur === 'yeni', odeme = tur === 'odeme', toplam = liste.reduce(function (a, c) { return a + c.r.t; }, 0);
  var baslik = odeme ? (liste.length > 1 ? '💳 <b>' + liste.length + ' müşteri teslimat bilgilerini girdi, ödemeyi tamamlamadı</b>' : '💳 <b>Teslimat bilgilerini girdi, ödemeyi tamamlamadı</b>')
    : yeni ? (liste.length > 1 ? '🛒 <b>' + liste.length + ' yeni sepet</b>' : '🛒 <b>Yeni sepet</b>')
    : (liste.length > 1 ? '⏳ <b>' + liste.length + ' sepet siparişe dönmeden bekliyor</b>' : '⏳ <b>Sepet siparişe dönmeden bekliyor</b>');
  var parca = gos.map(function (c) {
    var m = sepetMusteri(c.x, c.d, c.pre), u = sepetUrunler(c.d), dk = Math.max(1, Math.round((simdi - (yeni ? c.r.f : odeme ? Math.max(c.r.pa || 0, c.r.a || 0) : c.r.a)) / 60000));
    var wa = (m.izin || odeme) ? telefon(m.tel) : '';
    return '\n<b>' + para(c.r.t) + '</b> · ' + esc(m.ad || (m.eposta ? m.eposta : 'Ziyaretçi (giriş yapmamış)')) + (c.r.s ? ' · ' + esc(c.r.s) : '') + (!yeni ? ' · ' + dk + ' dk' : '') +
      (u.length ? '\nÜrünler: ' + u.join(', ') : '') +
      (m.ad && m.eposta ? '\nE-posta: ' + esc(m.eposta) : '') + (m.tel ? '\nTelefon: ' + esc(m.tel) : '') + (m.il ? '\nAdres: ' + esc(m.il) : '') +
      (m.uye && m.izin !== null ? '\nİletişim izni: ' + (m.izin ? '✅ var' : '❌ yok (ticari mesaj göndermeyin)') : '') +
      (wa.length >= 11 ? '\n<a href="https://wa.me/' + wa + '">WhatsApp\'tan yaz</a>' : '');
  });
  var ipucu = odeme ? '👉 Müşteri satın almaya çok yakındı. Siparişini tamamlamasına yardım etmek için arayabilirsiniz (kampanya / indirim mesajı göndermeyin; ticari ileti izni gerekir).'
    : yeni ? '👉 Müşteri şu an mağazanızda alışveriş yapıyor.'
    : '👉 Müşteri üye ve iletişim izni varsa sepetini hatırlatabilirsiniz. İzin yoksa ticari mesaj göndermeyin.';
  bildir(baslik + ' · ' + para(toplam) + '\n' + parca.join('\n') +
    (liste.length > gos.length ? '\n\n+' + (liste.length - gos.length) + ' sepet daha' : '') +
    '\n\n' + ipucu + '\n<a href="' + ayar().magaza + '/panel">Panele git</a> (Siparişler › Aktif Sepetler)');
}

function telefon(t) { var d = String(t || '').replace(/\D/g, ''); if (d.indexOf('0') === 0) d = '90' + d.slice(1); else if (d.length === 10) d = '90' + d; return d; }

/** Bağlantıyı denemek için: aktif sepetleri Günlük'e yazar. */
function test_sepetler() {
  var l = api('/admin-api/active_carts', { limit: 20 }) || [];
  Logger.log(l.length + ' aktif sepet');
  l.forEach(function (x) { Logger.log([(x.cart && x.cart.id) || x.id, x.priceWithTax, x.state, x.customerFirstname, x.customerEmail, x.updatedAt].join(' | ')); });
}
/** Sepet bildiriminin nasıl göründüğünü görmek için örnek bildirim gönderir. */
function test_sepetBildirimi() {
  sepetBildir([{ id: 0, x: { customerFirstname: 'Örnek', customerSurname: 'Müşteri', customerEmail: 'musteri@ornek.com', state: 'payment' },
    r: { t: 2250, f: Date.now() - 50 * 60000, a: Date.now() - 50 * 60000, s: 'Ödeme' }, d: { items: [{ productName: 'Örnek Ürün', quantity: 2 }] } }], 'bekle', Date.now());
}

/** Kontrol aralığını (AYAR.kontrolDk) değiştirdikten sonra çalıştırın. Kayıtlara dokunmaz. */
function zamanlayiciyiGuncelle() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kontrolEt') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kontrolEt').timeBased().everyMinutes(kontrolAraligi()).create();
  Logger.log('Zamanlayıcı: her ' + kontrolAraligi() + ' dakikada bir.');
}
function kontrolAraligi() { var d = +AYAR.kontrolDk || 1; return [1, 5, 10, 15, 30].indexOf(d) >= 0 ? d : 1; }


/** Yeni sipariş, bekçinin gördüğü bir sepetten mi geldi? (e-posta eşleşmesi; ziyaretçide teslimat bilgisindeki e-posta) */
function sepetSiparisEslestir(o) {
  var em = String(o.customerEmail || '').toLowerCase(); if (!em) return null;
  var adres = adresSiparisEslestir(o, em);
  var kayit = sepetKayitlari(), simdi = Date.now(), bul = null;
  Object.keys(kayit).forEach(function (k) { var r = kayit[k]; if (r.e === em && !r.o && simdi - r.f < 2 * 864e5 && (!bul || r.f > bul.r.f)) bul = { k: k, r: r }; });
  if (!bul) return adres;
  var uyarildi = bul.r.np || (adres && adres.uyarildi === 'odeme') ? 'odeme' : bul.r.nw0 ? 'bekle' : '';
  bul.r.o = String(o.id); bul.r.g = bul.r.g || simdi; bul.r.nw = 1; bul.r.np = 1;
  P.setProperty('c_' + bul.k, JSON.stringify(bul.r));
  return { dk: Math.max(1, Math.round((simdi - bul.r.f) / 60000)), uyarildi: uyarildi };
}
/** Günlük rapor için sepet satırı. */
function sepetRaporSatiri(gun) {
  if ((AYAR.sepetMod || 'ikisi') === 'kapali') return '';
  var bas = new Date(gun + 'T00:00:00+03:00').getTime(), bit = bas + 864e5, sk = sepetKayitlari(), n = 0, t = 0, d = 0;
  Object.keys(sk).forEach(function (k) { var r = sk[k]; if (!r.b && r.f >= bas && r.f < bit) { n++; t += +r.t || 0; if (r.o) d++; } });
  return n ? '\n🛒 Açılan sepet: <b>' + n + '</b> · ' + para(t) + ' · siparişe dönen: ' + d + ' (%' + Math.round(d / n * 100) + ')' : '';
}

/* =====================================================================
 * ADRES (SİPARİŞ ÖNCESİ BİLGİ) BİLDİRİMLERİ — üye olmayan müşteriler dahil
 *   GET /admin-api/pre_order_infos?sort=-id : müşteri teslimat adresini girip "Ödeme İşlemleri"ne
 *   geçtiği anda oluşan kayıt. IdeaSoft misafir sepetlerini aktif sepet listesinde göstermediği için
 *   "adres girildi" ve "ödemeyi tamamlamadı" bildirimleri buradan gelir.
 *   📝 Adres girildi (hemen) · 💳 ödemeyi tamamlamadı (odemeAdimiBekleDk sonra, aynı e-postayla sipariş yoksa)
 *   Kayıtlar: po_<id> (3 gün saklanır). TC kimlik no bildirimlere yazılmaz.
 * ===================================================================== */
function poOku(id) { if (!id) return null; var v = P.getProperty('po_' + id); try { return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function poYaz(id, r) { P.setProperty('po_' + id, JSON.stringify(r)); }

function adresKontrol() {
  var hemen = AYAR.adresBildir !== false, odemeMs = (+AYAR.odemeAdimiBekleDk || 0) * 60000;
  if (!hemen && !odemeMs) return;
  var izinYok = +P.getProperty('adresIzinYok') || 0;
  if (izinYok && Date.now() - izinYok < 6 * 3600e3) return;
  var liste;
  try { liste = api('/admin-api/pre_order_infos', { sort: '-id', limit: 50 }) || []; }
  catch (e) {
    if (/IZIN_YOK/.test(String(e.message))) { P.setProperty('adresIzinYok', String(Date.now())); Logger.log('Sipariş öncesi bilgi okunamıyor (izin yok).'); return; }
    throw e;
  }
  P.deleteProperty('adresIzinYok');
  var simdi = Date.now(), maxId = liste.reduce(function (m, x) { return Math.max(m, +x.id || 0); }, 0);
  var son = P.getProperty('sonAdres');
  if (son === null) { P.setProperty('sonAdres', String(maxId || -1)); Logger.log('Adres bekçisi başladı (son kayıt: ' + maxId + ').'); return; }
  son = Math.max(0, +son || 0);

  // yeni adres kayıtları
  var yeni = liste.filter(function (x) { return +x.id > son; }).sort(function (a, b) { return a.id - b.id; });
  yeni.forEach(function (x) {
    var r = { f: simdi, e: String(x.customerEmail || '').toLowerCase(), n: [x.customerFirstname || x.shippingFirstname, x.customerSurname || x.shippingSurname].filter(Boolean).join(' '),
      tel: x.shippingMobilePhoneNumber || x.shippingPhoneNumber || x.billingMobilePhoneNumber || '', il: [x.shippingTown, x.shippingLocationName].filter(Boolean).join(' / ') };
    if (hemen) { bildir(adresMesaj(r, 'yeni', simdi)); r.nn = 1; }
    poYaz(x.id, r);
  });
  if (maxId > son) P.setProperty('sonAdres', String(maxId));

  // ödemeyi tamamlamayanlar: süre doldu ve aynı e-postayla sipariş yok
  if (!odemeMs) return;
  var tum = P.getProperties(), bekleyen = [];
  Object.keys(tum).forEach(function (k) {
    if (k.indexOf('po_') !== 0) return;
    var r; try { r = JSON.parse(tum[k]); } catch (e) { return; }
    if (simdi - r.f > 3 * 864e5) { P.deleteProperty(k); return; }
    if (!r.np && !r.o && simdi - r.f >= odemeMs) bekleyen.push({ id: k.slice(3), r: r });
  });
  if (!bekleyen.length) return;
  var siparisler = api('/admin-api/orders', { sort: '-id', limit: 50 }) || [];
  bekleyen.forEach(function (b) {
    var sip = b.r.e && siparisler.filter(function (o) { return String(o.customerEmail || '').toLowerCase() === b.r.e && ['failed', 'in_transaction'].indexOf(o.paymentStatus) < 0; })[0];
    if (sip) { b.r.o = String(sip.id); poYaz(b.id, b.r); return; }       // sipariş vermiş: uyarı yok
    bildir(adresMesaj(b.r, 'odeme', simdi));
    b.r.np = 1; poYaz(b.id, b.r);
  });
}

function adresMesaj(r, tur, simdi) {
  var wa = telefon(r.tel), dk = Math.max(1, Math.round((simdi - r.f) / 60000));
  var bas = tur === 'yeni' ? '📝 <b>Müşteri teslimat adresini girdi</b> · ödeme adımında' : '💳 <b>Teslimat bilgilerini girdi, ödemeyi tamamlamadı</b> · ' + dk + ' dk';
  return bas +
    '\nMüşteri: <b>' + esc(r.n || '-') + '</b>' +
    (r.tel ? '\nTelefon: ' + esc(r.tel) : '') + (r.e ? '\nE-posta: ' + esc(r.e) : '') + (r.il ? '\nAdres: ' + esc(r.il) : '') +
    (tur === 'yeni' ? '\n\n👉 Müşteri şu an ödeme sayfasında. ' + (+AYAR.odemeAdimiBekleDk ? AYAR.odemeAdimiBekleDk + ' dk içinde sipariş gelmezse tekrar haber vereceğim.' : '')
      : '\n\n👉 Satın almaya çok yakındı. Siparişini tamamlamasına yardım etmek için arayabilirsiniz (kampanya / indirim mesajı göndermeyin; ticari ileti izni gerekir).') +
    (wa.length >= 11 ? '\n<a href="https://wa.me/' + wa + '">WhatsApp\'tan yaz</a>' : '') +
    '\n<a href="' + ayar().magaza + '/panel">Panele git</a>';
}

/** Yeni sipariş, adresini girmiş bir müşteriden mi? (sipariş bildirimine not eklemek için) */
function adresSiparisEslestir(o, em) {
  var tum = P.getProperties(), bul = null;
  Object.keys(tum).forEach(function (k) {
    if (k.indexOf('po_') !== 0) return;
    var r; try { r = JSON.parse(tum[k]); } catch (e) { return; }
    if (r.e === em && !r.o && (!bul || r.f > bul.r.f)) bul = { k: k, r: r };
  });
  if (!bul) return null;
  var uyarildi = bul.r.np ? 'odeme' : '';
  bul.r.o = String(o.id); bul.r.np = 1; P.setProperty(bul.k, JSON.stringify(bul.r));
  return { dk: Math.max(1, Math.round((Date.now() - bul.r.f) / 60000)), uyarildi: uyarildi };
}

/** TEST: son 5 sipariş öncesi bilgi (adres) kaydını Günlük'e yazar. */
function test_adresler() {
  var l = api('/admin-api/pre_order_infos', { sort: '-id', limit: 5 }) || [];
  Logger.log(l.length + ' adres kaydı');
  l.forEach(function (x) { Logger.log(['#' + x.id, [x.customerFirstname, x.customerSurname].join(' '), x.customerEmail, x.shippingLocationName, x.createdAt].join(' | ')); });
}

/** TEŞHİS: sepet / adres kaynaklarına erişimi ve kayıt sayılarını tek seferde gösterir. */
function test_teshis() {
  var a = ayar(), tok;
  try { tok = accessToken(); } catch (e) { Logger.log('TOKEN: ALINAMADI ❌ ' + e.message + ' → adim1 linkinden yeniden izin verin'); return; }
  Logger.log('TOKEN: VAR ✅ (son yenileme ' + Utilities.formatDate(new Date(+P.getProperty('refreshZamani') || 0), TZ, 'dd.MM.yyyy HH:mm') + ')');
  [['Siparişler', '/admin-api/orders?limit=1'], ['Ödeme kayıtları', '/admin-api/payments?limit=1'],
   ['Aktif sepet sayısı', '/admin-api/active_carts/count'], ['Aktif sepetler', '/admin-api/active_carts?limit=5'],
   ['Terk edilmiş sepet sayısı', '/admin-api/abandoned_carts/count'], ['Terk edilmiş sepetler', '/admin-api/abandoned_carts?limit=5&sort=-id'],
   ['Adres kayıtları (sipariş öncesi bilgi)', '/admin-api/pre_order_infos?limit=5&sort=-id']].forEach(function (k) {
    var r = UrlFetchApp.fetch(a.magaza + k[1], { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' }, muteHttpExceptions: true });
    var kod = r.getResponseCode(), m = r.getContentText(), ozet;
    if (kod === 200) {
      try { var j = JSON.parse(m); ozet = Array.isArray(j) ? j.length + ' kayıt' + (j[0] ? ' · ilk: ' + JSON.stringify(j[0]).slice(0, 160) : '') : JSON.stringify(j).slice(0, 120); } catch (e) { ozet = m.slice(0, 120); }
      Logger.log('✅ ' + k[0] + ': ' + ozet);
    } else Logger.log('❌ ' + k[0] + ': HTTP ' + kod + (kod === 403 ? ' (İZİN YOK)' : kod === 404 ? ' (uç nokta yok / paket kapalı)' : '') + ' ' + m.replace(/\s+/g, ' ').slice(0, 120));
  });
}

/* ---------- Hata uyarısı (yalnızca kurulumu yapan kişiye) ---------- */
function hataMaili(metin) {
  var a = ayar(), to = a.hataEposta; if (!to) return;
  var magaza = String(a.magaza).replace(/^https?:\/\//, '').replace('.myideasoft.com', '');
  try {
    MailApp.sendEmail({ to: to, subject: '⚠️ Ödeme Bekçisi çalışamıyor · ' + magaza,
      body: 'Mağaza: ' + a.magaza + '\nHata: ' + metin +
        '\n\nÇözüm: Script editöründe adim1_ayarlariKaydetVeYetkiLinkiAl fonksiyonunu çalıştırın, çıkan linki mağaza paneline girişli tarayıcıda açıp izin verin. Sonra test_durum ile kontrol edin.' +
        '\n\nBu uyarı günde en fazla bir kez gönderilir.' });
  } catch (e) { Logger.log('Hata maili gönderilemedi: ' + e); }
}

/** TEST: hataEposta adresine örnek bir uyarı gönderir. */
function test_hataMaili() { hataMaili('TEST — bu bir deneme uyarısıdır, bekçi çalışıyor.'); Logger.log('Test uyarısı gönderildi: ' + ayar().hataEposta); }

/* ---------- Günlük mail hakkı (ücretsiz Gmail ~100/gün) ---------- */
/** Hak azaldıysa bildirimi atla; gece raporu ve hata uyarısı için hak bırak. Atlanan sorunlu ödemeler gece raporunda yine listelenir. */
function kotaVar(html) {
  var kalan = MailApp.getRemainingDailyQuota();
  if (/^(✅ <b>BAŞARILI ÖDEME|🛒 <b>YENİ SİPARİŞ)/.test(html) && kalan <= 25) {   // başarılı sipariş maili: sorunlu ödemelere yer kalsın
    Logger.log('Mail hakkı azaldı (' + kalan + ' kaldı), başarılı sipariş maili atlandı (gece raporunda var).');
    return false;
  }
  if (kalan > 6) return true;
  if (/GÜNLÜK SİPARİŞ RAPORU|çalışamıyor/.test(html) && kalan > 0) return true;
  Logger.log('Mail hakkı azaldı (' + kalan + ' kaldı), atlandı: ' + String(html).split('\n')[0]);
  return false;
}