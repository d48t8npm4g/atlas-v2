# Atlas %100 Tamamlanma Planı

**Rapor tarihi:** 27 Kasım 2026
**Kapsam:** Kullanıcının 16 maddelik Atlas kabul listesi  
**Kaynak:** `ATLAS_PROGRESS.md`, mevcut yerel kod incelemesi ve 26 Kasım'da çalıştırılan kontroller

## Yönetici özeti

Atlas için %100, yalnızca ekranların açılması veya kodun derlenmesi anlamına gelmiyor. Her iş alanında veri modeli, API davranışı, rol/fabrika güvenliği, işlem kayıtları ve ilgili kabul akışı birlikte tamamlanıp doğrulanmalı.

27 Kasım güncel kayıtlı tablo: **16 alan kısmi**, **0 alan eksik**, **0 alan tamamlanmış kabul**. Kaba, eşit ağırlıklı izleme puanı `(16 × 50 + 0 × 0) ÷ 16 = %50` olur. Bu ürünün hazır/bağımsız kabul yüzdesi değildir; hiçbir madde tüm kabul kapılarıyla kapanmış değildir. Önceki konuşmalardaki %70 tahmininin hesabı kayıtlı olmadığı için başlangıç noktası sayılmamıştır.

Mevcut kodda cookie/JWT oturumu, roller, audit, fabrika kapsamı, alış/satış faturası, üretimden bitmiş ürün lotu, kalite onayı, satış/iade stok hareketi ve parti maliyet tahmini için uygulama temelleri var. Hat KPI ekranı/API'si ve eklemeli güvenlik olay defteri kodlandı. 27 Kasım'da yeni satış iade trigger migration'ı ve tam ticari zinciri kapsayan E2E senaryosu eklendi; temiz disposable PostgreSQL'de **40 migration, 4 suite / 31 test** geçti. Ortak gider aktif üretim süresine göre tek para biriminde paylaştırılıyor. Bu yeni migration canlı `atlas` DB'ye uygulanmadı. Offline ilk kapsam olarak şifreli IndexedDB kuyruğunda yalnız stok hareketi/ters kayıt ve idempotent eşitleme eklendi; tüm modülleri offline açma, cold-start cache, çoklu cihaz çakışması ve saha kabulü açık. Kullanıcı resmi e-Fatura/e-Arşiv istedi; sağlayıcı/sandbox hesabı ve credential'ı yok. 26 Kasım'daki şifreli 39 migration yedeği ve izole restore kanıtı duruyor; offsite kopya, taşınabilir kurtarma, hata alarmı ve restore edilmiş DB'ye bağlı uygulama kabulü hâlâ açık. Bu sonuçlar gerçek kullanıcı/rol kabulinin yerine geçmez.

## Bugünkü çalışma ve repo durumu

- Kod kontrolleri (27 Kasım): backend build, 21 suite / 216 unit test, 4 suite / 31 disposable E2E; frontend TypeScript/lint, 16 unit test ve 24 rotalı production build başarılı.
- Çevrimdışı stok kuyruğu sonrası frontend TypeScript, değişen dosyalarda ESLint ve 16 birim testi tekrar geçti; ayrı `atlas-build-check-offline-elevated` çıktısında 24 rotalı production build başarılı. Geçici build klasörleri ve Next.js'in `tsconfig.json`'a otomatik eklediği iki geçici build-type yolu temizlendi.
- Runtime (26 Kasım son durum): Compose migrator exit `0`; 37→39 migration uygulandı. PostgreSQL yeni hat/olay tablolarını ve iki trigger'ı gösteriyor. API `ok`, DB `connected`, frontend `/` ve `/production/lines` HTTP 200, hat performans endpoint'i oturumsuz istekte `401`. Gerçek DB negatif trigger testleri geri alındı ve test satırı bırakmadı.
- Kabul sınırı: tam alış/kalite/üretim/satış/iade zinciri şimdi yalnızca disposable E2E ortamında kanıtlandı; Admin/mesul müdür/operatör tarayıcı kabulü, rol matrisi, eşzamanlı stok işlemleri ve çapraz-fabrika genel izolasyonu saha/API kabulinde tamamlanmadı. Yeni 40. migration canlı DB'ye uygulanmadı. Yeni 29.074 bayt şifreli 39 migration yedeği izole PostgreSQL'e gerçekten geri yüklendi ve uploads checksum'ları eşleşti; restore sonrası uygulama sorgusu ayrı doğrulanmadı.
- Fabrika: varsayılan fabrika ve mevcut kayıtlar taşındı; fabrika seçici, erişilebilir fabrika listesi, oluşturma, üyelik/rol yönetimi, ad düzenleme ve aktif/pasif API/UI mevcut. Bu turda API/build health doğrulandı; iki fabrika arasında negatif izolasyon kabulü yapılmadı. Bunlar kanıtlanana kadar ikinci fabrika açılmamalı.
- Git: `origin` ve yerel `master` farklı commitlerdeydi; çalışma kopyasında 107 değiştirilmiş izlenen yol ve 60 izlenmeyen yol vardı. Bu rapor ve mevcut çalışma remote'a push edilmedi. Commit ilişkisi fetch olmadan karşılaştırılmadı; bu değişiklikleri sıfırlama veya üzerine yazma.
- İzole E2E koşucusu `backend/scripts/test-e2e-isolated.ps1` geçici PostgreSQL'e tüm migration'ları uygular ve sonunda konteyneri kaldırır. 27 Kasım tam alış→kalite→üretim→bitmiş lot→satış→iade senaryosu 40 migration, 4 suite ve 31 testte geçti. Test sırasında bulunan iade trigger hatası yeni migration'da düzeltildi. #16'da restore edilmiş uygulama, saha/rol, çapraz-fabrika ve gerçek kullanıcı kabul kapıları hâlâ açık.

## Alan bazında tamamlanma planı

### 1. Giriş ve kullanıcılar — Kısmi — 1–2 iş günü

**Mevcut:** Parola/JWT cookie oturumu, aktif/pasif kullanıcı, parola yenileme temeli, giriş/ret/çıkış olayları, oturum sürümünü artırarak eski oturumu iptal etme, ad-soyad güncelleme ve üst menü yenileme kodu var. Yeni kullanıcı için ad-soyad zorunlu. API ve bazı E2E akışları daha önce doğrulandı.

**Kalan işler:**

- Gerçek yönetici hesabıyla giriş, çıkış, hatalı parola, pasif hesap ve kilit süresi senaryolarını tarayıcıda doğrula.
- Parola sıfırlama e-postasının gerçek SMTP yapılandırmasıyla gönderildiğini ve linkin tek kullanımlık/süreli olduğunu doğrula.
- Parola değişince eski cookie/oturumun geçersiz kaldığını, yeni oturumun çalıştığını doğrula.
- Yeni ve eski hesaplarda ad-soyad, profil kaydı ve topbar değerinin uçtan uca aynı olduğunu kontrol et.
- Hız sınırı/hesap kilidi kullanıcıya anlaşılır hata ve tekrar deneme süresi göstermeli.

**%100 kanıtı:** Temiz tarayıcıda gerçek kullanıcı akışı; başarılı/başarısız giriş, çıkış, parola yenileme ve aktiflik kabulü; ilgili auth audit kayıtları; eski token ile 401/unauthorized sonucu.

**Bağımlılık:** Gerçek SMTP değerleri ve bir yönetici kullanıcının manuel tarayıcı kabulü.

### 2. Roller ve yetkiler — Kısmi — 3–5 iş günü

**Mevcut:** `ADMIN`, `RESPONSIBLE_MANAGER`, `QUALITY`, `PRODUCTION`, `WAREHOUSE`, `VIEWER` ve eski kullanıcılar için geçiş rolü `OPERATOR` var. Bazı backend yazma işlemleri ve arayüz aksiyonları role göre kısıtlanmış.

**Kalan işler:**

- Her rol için ekran, API metodu, okuma/yazma/silme ve veri kapsamını içeren tek rol matrisi çıkar.
- Tüm hassas endpoint’lerde hem izinli hem reddedilen istekleri doğrula; gizli düğme tek başına yetkilendirme değildir.
- Yönetici kullanıcı yönetimi, kalite onayı, üretim tüketimi ve depo stok kabulü arasındaki sınırları tamamla.
- Kullanıcı devre dışı bırakma, son aktif yöneticiyi koruma ve rol değişiminde oturum iptalini doğrula.
- Çok fabrikalı yapıda rolün kullanıcı geneli yerine her fabrika üyeliği üzerinden uygulandığını doğrula.

**%100 kanıtı:** İzole test verisinde her rol için pozitif/negatif API matrisi; menü ve doğrudan URL kontrolü; audit kaydında aktörün o fabrikadaki rolü.

**Bağımlılık:** Fabrika üyeliği ve seçili fabrika bağlamı.

### 3. Çok fabrikalı yapı — Kısmi — 5–8 iş günü

**Mevcut:** `Factory` ve `FactoryMembership` modeli/migration'ı var; eski veriler `Merkez Fabrika`ya taşındı. JWT varsayılan veya seçilmiş fabrika üyeliğini ve üyelik rolünü her istekte kontrol ediyor. Üst menü fabrika seçicisi erişilebilir aktif fabrikalara göre çalışıyor ve kimliği API header'ına ekliyor. Fabrika ekranında oluşturma, kullanıcıyı ekleme, fabrika bazlı rol/üyelik aktifliği, ad düzenleme ve fabrikayı kapatma/yeniden etkinleştirme var. Backend build/lint, frontend typecheck/lint ve API health doğrulandı.

**Kalan işler:**

- İki gerçek fabrika ve farklı rollerle okuma/yazma, doğrudan ID, hata yanıtı ve eşzamanlı üyelik değişimi negatif kabulini yap.
- Dashboard, global arama, audit, belge indirme, filtre seçenekleri, dışa aktarma ve tüm alt kayıtların fabrika sınırını endpoint bazında denetle; eksikleri düzelt.
- İki fabrikanın aynı lot/parti numarasını kullanmasını uçtan uca doğrula; erişilemeyen fabrikadan ID ile kayıt okumayı/yazmayı reddet.
- Pasifleştirme/yeniden etkinleştirme, seçili fabrikanın dışarıdan kapatılması ve son yönetici korumalarını gerçek kullanıcılarla kabul et.

**%100 kanıtı:** İki fabrika ve farklı rollerle okuma, arama, dashboard, dosya ve yazma negatif testleri; bir fabrikanın kullanıcı/lot/COA/parti verisi diğerinde görünmemeli. Bu kabulden önce ikinci fabrika açılmamalı.

**Bağımlılık:** Yeni iş modülleri bu güvenlik temeline göre geliştirilmelidir.

### 4. Denetim kayıtları — Kısmi — 2–4 iş günü

**Mevcut:** Giriş başarı/ret/çıkış olayları, aktör snapshot alanları ve `AuditLog` için append-only veritabanı trigger'ı var. Önceki E2E doğrulaması auth olaylarının yazıldığını ve audit satırlarının değiştirilmesinin reddedildiğini göstermiş.

**Kalan işler:**

- Yeni satın alma, satış, maliyet, fabrika üyeliği, stok ters hareketi ve üretim aşaması işlemlerine aktör, zaman, fabrika, önce/sonra verisini ekle.
- Her mutation için denetim interceptor kapsamını kontrol et; dosya ekleme/indirme ve iş kararı olaylarını da anlamlı biçimde kaydet.
- Başarısız iş işlemlerinin ve yetkisiz denemelerin kapsamını kararlaştırıp uygula; sırları/şifreleri audit'e koyma.
- Saniye gösterimi ve zaman dilimi davranışını liste, detay ve CSV'de doğrula.
- Rol bazlı audit görüntüleme, saklama süresi ve yedek politikası tanımla.

**%100 kanıtı:** Temsili her iş alanında kim/ne zaman/hangi fabrikada/ne değişti kaydı; uygulama rolüyle UPDATE/DELETE reddi; audit ekranı/API erişim matrisi.

### 5. İzlenebilirlik — Kısmi — 4–7 iş günü

**Mevcut (2026-11-26):** Üretimden fabrika/lot eşleşmeli `FinishedProductLot`, karantina, aktörlü tek-seferlik kalite release/reject ve release miktarı için değişmez giriş hareketi var. Satış faturası satırı lota bağlanıyor; kesinleşmede stok yeterliliği/idempotency ile lot bakiyesi düşüyor, iade özgün satış satırı ve lota bağlı kısmi `RETURN` hareketi ekliyor. Hammadde detayından üretim tüketimlerine, üretim detayından hammadde/COA'ya ve bitmiş ürün lotundan satış faturası/iadelerin stok hareketlerine erişim mevcut; yeni read-only trace backend'i deploy edildi. Hat/DB migration'ları ve trace code canlı stack'te derlendi. Ancak gerçek Admin/operatör tarayıcı kabulü, bağımsız ileri/geri mutabakat ve birden çok çıktı lotu açık.

**Kalan işler:**

- Kalite karantina, release/reject, yetkisiz rol reddi ve append-only karar geçmişini API/UI ile gerçek kullanıcı akışında doğrula.
- Birleşik batch → hammadde alış faturası/COA/analiz → bitmiş ürün → satış/iade sorgusunu, hammadde tarafındaki bağlı satın alma faturası ve tüm tarih/saat/miktar alanlarıyla tek rapora tamamla; yeni batch/lot ilişki genişletmesini runtime'da doğrula.
- Bir üretim batch'inin bölünmüş/yeniden işlenmiş çıktısını ve birden fazla lot üretmesini kapsayacak kararı ver; mevcut ilk sürüm bir batch → bir çıktı lotu kabul ediyor.
- Tek batch'ten bölünmüş/yeniden işlenmiş çıktı ve birden çok lot kararını ver.
- Yetkili/izinsiz kalite-satış/iade ve eşzamanlı stok akışını canlı DB'de kabul et.
- Tüm ilişkilerde miktar, fabrika ve zaman bağlantısını koru.

**%100 kanıtı:** DB'de batch tamamlanınca tek bir karantina lotu oluşur; kalite rolü gerekçeli release/reject kaydı yapar; satış/iadeler sadece doğru lotun stok defterini etkiler; bitmiş ürün/satış lotundan tüm girdi hammadde lotları ve kalite belgeleri, hammaddeden de üretim/satış/iade kayıtları bulunur.

**Bağımlılık:** Satın alma lot kabulü, bitmiş ürün çıktısı ve satış lot eşlemesi.

### 6. Alış faturaları — Kısmi — 6–10 iş günü

**Mevcut (2026-11-26):** Factory-scoped taslak/kesinleştirme API'si ve `/purchases` ekranı; PDF/PNG/JPEG belge, tedarikçi/fatura/tarih/para birimi, lot/satır/miktar/birim fiyat/KDV/ek maliyet; stokla atomik post ve idempotency var. Fatura/lot bağlantılı append-only `IN` hareketi ve ek maliyet dağıtımı eklendi. Önceki hedefli stok/fatura testleri 37/37 geçti. Migration canlı DB'ye uygulandı; gerçek DB dosya yükleme, stok post ve rol akışı henüz kabul edilmedi. Kesinleşmiş belge düzeltmesi/credit note ve resmi e-fatura yok.

**Kalan işler:**

- Gerçek DB'de dosya yükleme, tekrar kesinleştirme, stok ve rol/fabrika kabulini doğrula.
- Kesinleşmiş alış belgesi için düzeltme/credit note ve ters stok hareketi akışını tanımla.
- E-Fatura/E-Arşiv kapsamını karar altına al; resmi entegrasyon gerekiyorsa sağlayıcıyı seçip API/numara/ret akışını ekle.
- Gerçek kayıtlarla fatura satırı ve lot maliyeti mutabakatı yap.

**%100 kanıtı:** Örnek alış faturası yüklenir, kaydedilir, lot/miktar/maliyet ve stok hareketiyle eşleşir; mükerrer kabul ikinci kez stok yazmaz; iptal karşı hareket bırakır; audit ve traceability bağları tamamdır.

**Bağımlılık/karar:** İlk sürüm yalnızca iç satın alma kaydı mı olacak, yoksa Türkiye e-Fatura/e-Arşiv entegrasyonu da mı gerekecek? Resmî entegrasyon/format dahilse sağlayıcı ve mevzuat kapsamı ayrıca kararlaştırılmalı.

### 7. Satış ve faturalar — Kısmi — 7–12 iş günü

**Mevcut (2026-11-26):** Factory-scoped iç satış faturası taslak/liste/detay API'si ve `/sales` ekranı; müşteri adı/vergi numarası/e-postası; lot/miktar/fiyat/KDV satırları; decimal para toplamları; taslak güncelleme/iptal; ADMIN/WAREHOUSE kesinleştirme ve sorumlu yönetici okuma yetkisi var. Kesinleştirme UUID idempotency ve lot kilidiyle yalnız stokta yeterli/kalite onaylı lotu tek transaction'da düşüyor. Kısmi/tam iade özgün fatura satırına bağlanıyor, satılan miktar üst sınırını ve iade idempotency'sini denetliyor, aynı lota stok ekliyor. Değişmez stok hareketleri, bakiye snapshot'ı ve audit eklendi. Önceki hedefli backend testleri ve frontend/build kontrolleri geçti. Satış migration'ı canlı DB'ye uygulandı; API healthy. Gerçek fatura/rol/stok tarayıcı kabulü açık. Bu iç fatura kaydıdır; resmi e-Fatura/E-Arşiv üretip göndermiyor.

**Kalan işler:**

- DB trigger'ı, stok yeterliliği ve yarış koşulunu PostgreSQL'de iş akışı kabulinde doğrula.
- Müşteri ana veri kartı/arama ve müşteri bazlı satış geçmişi ekle; bugün müşteri bilgisi fatura üzerinde snapshot.
- İade/iptal finansal mutabakatı ve credit note/geri ödeme belgesini tanımla; mevcut iade yalnız miktar ve hesaplanan credit total kaydıdır.
- Fatura görüntüleme/yazdırma ve gerektiğinde ek belge yüklemesini ekle.
- E-Fatura/E-Arşiv kapsamını belirle; resmi entegrasyon gerekiyorsa sağlayıcı, durum, hata/tekrar deneme ve resmi numarayı ekle.
- E-Fatura/E-Arşiv entegrasyon kararı çıkarsa sağlayıcı, gönderim durumu, hata/yeniden deneme ve resmi numarayı modele ekle.

**%100 kanıtı:** Aynı satış isteği iki kez geldiğinde stok bir kez düşer; yetersiz stok reddedilir; iptal/iade yalnız ilgili lotu geri alır; fatura toplamı satır/vergi toplamıyla mutabık olur; audit ve ileri/geri traceability çalışır.

**Bağımlılık:** Bitmiş ürün lotu/kalite release/stok hareketi kodlandı ve migration uygulandı; canlı iş akışı kabulü açık.

### 8. Stok işlem güvenliği — Kısmi — 3–5 iş günü

**Mevcut (2026-11-26):** Hammadde stok için idempotency, bakiye ve ters hareket/append-only korumaları var. Bitmiş ürün defteri kalite release, satış çıkışı ve aynı lota iade hareketini; fabrika, lot, kaynak belge, miktar, birim, aktör, before/after bakiye ve tekrarlama anahtarını bağlar. Her satış/iade hareketi ve değişmezlik DB migration'ında guard'lanmıştır. Önceki sales/lot/stage hedefli test paketi 41/41 geçti. Migration'lar canlı PostgreSQL'e uygulandı, API ve DB healthy; stok mutabakat/yarış kabulü yapılmadı.

**Kalan işler:**

- Hareket enum'larını ve trigger'ları quality release → sale → partial/full return bakiye mutabakatıyla kabul et.
- Satış reversal/geri ödeme belgesi ile fiziksel iade stoğu aynı durum sanılmasın; kalite iade incelemesi ve yeniden karantina kararını tanımla.
- Hammadde ve bitmiş ürün hareketlerini tek ortak rapor/defter sorgusuna bağla; fabrikanın çapraz sızıntı negatif testini ekle.
- Eşzamanlı satış/iade, tekrar anahtarı, yetersiz stok, rezervasyon ve çift iade davranışını gerçek PostgreSQL'de doğrula.
- Frontend hata sonrası anahtarın korunması ve başarılı istek sonrası yeni işlemde yenilenmesini tarayıcıda kontrol et.

**%100 kanıtı:** Ledger satırı değiştirilemez; mükerrer/yarışan işlem tek etki üretir; iptal ve iadeler ayrı ters hareket üretir; her hareketten önce/sonra bakiye ve toplam stok tutarlıdır.

### 9. Parti maliyeti — Kısmi — 5–8 iş günü

**Mevcut (2026-11-27):** Yeni hammadde tüketiminde kullanım anından önce kesinleşmiş, aynı fabrika/lot alış faturalarının net bedeli + faturaya dağıtılmış ek maliyetleri ağırlıklı ortalama ile snapshot'lanır. Kaynak fatura ve satır numarası, miktar, birim, para birimi ve kaynak fiyatı saklanır; sonradan gelen alış kaydı geçmiş batch maliyetini değiştirmez. Vergi maliyete dahil değildir. Kaynağı olmayan veya karışık para birimli lot bilinmiyor/eksik olarak işaretlenir. Tamamlanmış partiye işçilik, enerji, makine, kalite, genel gider ve diğer ek kayıtlar kaynak numarası + idempotency ile eklenebilir; mükerrer kaynak engellenir ve silme yerine aynı tutarda tek ters kayıt kullanılır. Kullanıcının seçimiyle, birden çok tamamlanmış partinin ortak gideri aktif üretim aşaması süresine (duruş hariç) göre kuruş hassasiyetinde paylaştırılır. Aynı paylaştırma grubu içindeki mevcut maliyetler ve gider aynı para biriminde olmalı; karışık para birimi reddedilir. ADMIN/RESPONSIBLE_MANAGER API'si ve üretim listesindeki form eklendi. Yardımcı testler 9/9 ve E2E dağıtım/tekrar/para çatışması kontrolleri geçti. `20261127100000_fix_sales_return_stock_movement_guard` dahil yeni migration yalnız disposable DB'ye uygulandı; canlı DB'de doğrulanmış migration sayısı hâlâ 39.

**Kalan işler:**

- Seçilen süre/tek para birimi politikası kodlandı; finansın üretim süresi tanımını ve duruş hariç hesabı saha örnekleriyle onayla.
- Tek para birimi dışındaki mevcut satın alma kaydı kaynaklarını hangi sabit para birimine dönüştüreceğine karar ver; kur sağlayıcısı/tarihi ve yuvarlama politikasını, gerekirse fatura kur snapshot'ını ekle. Bugünkü rapor kurları otomatik toplamaz ve aynı dağıtımda farklı para birimlerini toplamaz.
- Kaynakların tamamlandığını finans/yetkili kullanıcıya onaylatan kapanış akışı ekle; maliyeti bitmiş ürün lotu ve satış marjıyla ilişkilendir.

**%100 kanıtı:** Örnek bir partide fatura lot maliyetleri ve giderler toplamı açıklanabilir; parti toplam maliyeti ve birim maliyeti tekrar hesaplanabilir; çift yazım yok ve kaynak satırlarına geri gidilebilir.

**Bağımlılık/karar:** Kullanıcı politikayı seçti: ortak gider gerçek aktif üretim süresine göre bölünecek ve her dağıtım tek para birimi kullanacak. Finans ekibiyle maliyet kaynağı/tahakkuk ve eski dövizli alışların muhasebe para birimine çevrim kuralı hâlâ onaylanmalı.

### 10. Üretim süreleri — Kısmi — 3–5 iş günü

**Mevcut (2026-11-26):** Üretim aşaması modeli, hedef dakika, `START/PAUSE/RESUME/COMPLETE` eklemeli olayları, duruş nedeni/notu, aktör kimliği, JSON güvenli sıra numarası, aktif/duruş/gerçekleşen süre hesabı ve fabrika bazlı tamamlanmış aşama ortalamaları eklendi. Aşama başlatma/duraklatma/bitirme ve başlamamış planı kaldırma ekranı mevcut. Önceki hedefli testler 30/30; Nest build ve backend/frontend lint, frontend typecheck başarılı. Migration canlı DB'ye uygulandı, API healthy; kullanıcı/rol/fabrika kabulü yapılmadı ve alan bu nedenle hâlâ kısmi.

**Kalan işler:**

- Ürün/üretim akışına göre gerçek aşama sözlüğünü kullanıcıyla doğrula; mevcut kod serbest aşama kodu/adı kabul eder.
- PostgreSQL trigger'ları ve aynı parti için yarışan/yanlış sıralı geçişleri gerçek DB iş akışında doğrula.
- Yetkili ve izinsiz roller, çok fabrika kapsamı ve aktör/audit kayıtlarını negatif kabul senaryolarıyla doğrula.
- Hedef/gerçekleşen aktif süre, duruş nedeni/süresi ve ortalama raporunu gerçek üretim partileriyle bağımsız mutabık kıl.
- Tüm olay zamanlarının UTC saklandığını ve farklı saat dilimlerinde doğru gösterildiğini gerçek kullanıcı akışında doğrula.

**%100 kanıtı:** Migration ve DB korumaları çalışır; bir üretim partisi için aşama ve duruşlar rollerle kaydedilir; toplam aktif/duruş süreleri batch süresiyle açıklanır; fabrika sınırı, audit, eşzamanlılık ve hatalı olay reddi gerçek PostgreSQL ve UI kabulinde kanıtlanır.

### 11. Hat performansı — Kısmi — kalan yaklaşık 3–5 iş günü

**Mevcut (2026-11-26):** Fabrika kapsamlı `ProductionLine`, benzersiz hat kodu ve isteğe bağlı parti süre hedefi eklendi. Üretim emri aktif hatta bağlanabiliyor; hedef dakika partiye snapshot olarak kopyalanıyor. `GET /production-lines/performance` planlanan/gerçek miktarı ölçü birimine göre, kalite release oranını yalnızca serbest/reddedilmiş lotlardan, süre hedefinde bitiş oranını yalnızca hedefi ve zamanları bulunan partilerden, altı temel alanın doluluk oranını ve bildirilen güvenlik olaylarını hesaplıyor. `POST /production-lines` Admin/mesul müdürle sınırlı. Üretim hattı ekranı ve partiye aktörlü güvenlik olay defteri eklendi. DB trigger'ı olayları append-only tutuyor ve parti/hat/fabrika/üyelik eşleşmesini kontrol ediyor. Sıfır olay güvenlik kanıtı değildir; çalışan-saat maruziyet verisi null gösteriliyor.

**Doğrulama:** Prisma schema validate/generate, Nest build, ilgili backend ESLint, hedefli maliyet/hat/parti testleri **35/35**, frontend TypeScript ve ilgili ESLint geçti. `20261126210000_add_production_line_kpis_and_safety_ledger` ve `20261126211000_guard_production_batch_line_factory` uygulandı; live DB 39 migration. Migration öncesi şifreli yedek alındı. DB'de rollback-only testler append-only UPDATE/DELETE, hat hedef snapshot uyuşmazlığı ve çapraz fabrika hat atamasını reddetti. Gerçek rollerle form/kullanılabilirlik kabul testi yapılmadı.

**Kalan işler:**

- Zaten canlı DB'de doğrulanan fabrika/hat snapshot ve append-only UPDATE/DELETE kontrollerine ek olarak yanlış aktör ve iptal parti senaryolarını PostgreSQL'de kabul et; mevcut pozitif/negatif kontrolleri dokümante et.
- Saha ile ürün/hat/vardiya ve etkili tarih bazlı hedefleri; kalite kusur sınıfları ve kabul eşiğini tanımla. Plan miktarı/gerçek miktar oranı resmi hat kapasite hedefi değildir.
- Olay olmayan zamanı güvenli kabul etme; çalışan-saat/tehlike maruziyeti, düzeltici faaliyet ve risk inceleme kaydını tamamla.
- Rol/fabrika negatif kabulini ve rapor hesabının bağımsız mutabakatını operatör/mesul müdürle doğrula.

**%100 kanıtı:** Konfigüre hedeflerle elle hesaplanmış KPI eşleşmesi; miktar, kalite retleri, süre, duruş ve güvenlik olay/çalışan-saati sayımlarının mutabakatı; gerçek PostgreSQL append-only/fabrika/rol kabul testi ve saha kullanıcılarının ekran kabulü.

### 12. Masaüstü kullanım — Kısmi — 2–4 iş günü

**Mevcut:** `start-atlas.ps1` Docker API/PostgreSQL'i başlatıp health kontrol ediyor, frontend'i açıyor ve anlaşılır hata mesajları gösteriyor.

**Kalan işler:**

- Temiz Windows makinesi için kurulum ve kaldırma adımlarını paketle; Docker Desktop/Node gereksinimini açıkça ele al.
- Masaüstü simgesi/kısayolu, servisleri başlat/durdur ve hazır/hata durumunu sun.
- Uygulama/DB kapalıyken, port doluyken, Docker hazır değilken ve migration başarısızken kurtarma adımlarını göster.
- Log dosyası konumu, boyut/rotasyon ve destek için tanılama çıktısı ekle.
- Temiz kurulum ve güncelleme/geri dönüş senaryosunu kullanıcı hesabıyla dene.

**%100 kanıtı:** Önceden Atlas bulunmayan Windows makinesinde kurulumdan sonra simgeyle başlar; durdurup yeniden başlatma, güncelleme, health kontrolü ve hata kurtarma doğrulanır.

**Bağımlılık/karar:** Dağıtım Docker Desktop'a mı dayanacak, yoksa kullanıcıya Docker göstermeyen farklı bir paket mi isteniyor?

### 13. Offline çalışma — Kısmi — 8–15 iş günü

**Mevcut:** Hammadde stok hareketi/ters kayıt için IndexedDB'de kullanıcı ve fabrika kapsamlı AES-GCM şifreli kuyruk var. Bağlantı gelince mevcut UUID idempotency anahtarıyla sırayla gönderiyor; her hareket öncesi kullanıcı oturumunu doğruluyor ve fabrikanın kimliğini isteğe sabitliyor. Aynı lotta hata sonraki kaydı bekletiyor ve kullanıcıya conflict durumu veriyor. Sunucu kabul edene kadar bakiye değişmiyor.

**Kalan işler:**

- Uygulama kabuğu ve gerekli hammadde/lot/stok referanslarını şifreli, güncellik bilgili offline önbelleğe al; internet yokken soğuk açılış ve doğrudan rota kullanımını destekle.
- Offline desteklenecek alış, kalite, üretim, satış ve diğer işlemleri ayrı ayrı sınırla; stok kuyruğu dışında kalan modüller henüz offline değildir.
- Eşitlemede sıra, yeniden giriş/üyelik iptali, yetki ve sunucu yanıtı kaybı için audit edilebilir çözüm ekranı ekle; error/conflict kaydını güvenli şekilde sakla.
- İki terminalin aynı lot/partiyi değiştirmesi, stok yetersizliği ve üyelik iptali senaryolarına çakışma politikası tanımla.
- Offline veride sır/kişisel veri saklama süresini ve cihaz kaybı politikasını belirle.

**%100 kanıtı:** İnternet kesilmesi/yeniden bağlanma, mükerrer gönderim, iki cihaz çakışması, hatalı oturum ve başarısız senkronizasyon senaryoları veriyi kaybetmeden ve çift stok etkisi yaratmadan tamamlanır.

**Bağımlılık/karar:** Kullanıcı offline işlem ve senkronizasyonu seçti. Güvenli ilk stok hareketi kapsamı kodlandı; saha keşfi, kapsam genişletme ve offline kabul testi açık.

### 14. Yedekleme ve kurtarma — Kısmi — 2–4 iş günü

**Mevcut:** `backup-atlas.ps1` PostgreSQL ve COA/alış faturası dosyalarını tutarlı arşive alır; tablo sayısı, migration durumu ve dosya SHA-256 değerlerini manifest'e yazar. AES-256-CBC + HMAC-SHA256 arşiv şifrelemesi ve Windows DPAPI CurrentUser anahtar koruması var. Her gün 02:00 için Windows görevi kurulu (kaçan çalışma kullanıcı girişinde başlar); 30 günlük saklama ve log var. Final şifreli yedek `atlas-backup-20261126-200722.atlasbak` **39 migration** içeriyor; `test-atlas-restore.ps1` bunu izole geçici PostgreSQL'e gerçekten geri yükledi ve tablo sayıları, migration durumu ve upload checksum'ları eşleşti. Eski düz ZIP ve migration öncesi geçici dump şifreli kopyalarla checksum eşleştikten sonra düz biçimden kaldırıldı.

**Kalan işler:**

- Yedekleme başarısız olduğunda görünür alarm ve günlük üret.
- Offsite/ayrı disk kopyası ve başka Windows profiline/cihaza güvenli kurtarma anahtarı sürecini kur; mevcut DPAPI CurrentUser yedeği aynı Windows profiline bağlıdır.
- Restore edilmiş veritabanını çalışan Atlas uygulamasına bağla; API health ve örnek lot/COA/parti sorgusunu doğrula. Şu an restore testi DB ve uploads doğrular; uygulama bu izole DB'ye bağlanmıyor.
- RPO/RTO hedefi ve düzenli tatbikat sıklığını yazılı hale getir.

**%100 kanıtı:** Zaman damgalı yedekten izole ortam başarıyla geri yüklenir; kayıt ve dosya sayıları/checksum'ları mutabık; uygulama health ve örnek lot/COA/parti sorgusu başarılı.

**Açık risk:** Yedekler şu an aynı bilgisayardaki `%LOCALAPPDATA%\Atlas\Backups` dizininde ve şifre çözme anahtarı aynı Windows profiline bağlı. Disk/profil kaybına karşı koruma ve farklı cihaza restore kanıtı henüz yok.

### 15. Kullanım kolaylığı — Kısmi — 3–5 iş günü

**Mevcut:** Bazı iş ekranları, filtreler ve rol bazlı arayüz aksiyonları var; sade Türkçe, tüm roller için anlaşılır akış ve gerçek ürün görselleri tam değil.

**Kalan işler:**

- Login dahil tüm menü, form, buton, hata ve boş durum metinlerini sade Türkçeye çevir ve tek terim sözlüğü uygula.
- Depo, kalite, üretim, mesul müdür ve yönetici için baştan sona temel görev akışlarını sadeleştir.
- Dokunmatik/büyük kontroller, klavye erişimi, dar ekran ve yüksek zoom'u gözden geçir.
- Durum/başarı/uyarı renklerine metin/ikon açıklaması ekle; hata mesajı kullanıcının yapabileceği sonraki adımı söylesin.
- Gerçek ürün görselleri için lisanslı/sağlanmış görsel kullan; dosya kaynağı ve kullanım hakkını kaydet.
- Her rol için en az bir kullanıcıyla kısa görev bazlı kullanılabilirlik turu yap ve bulunan engelleri kapat.

**%100 kanıtı:** Beş rol belirlenen görevleri dokümansız veya düşük destekle tamamlar; kritik yanlış işlem/terim engeli kalmaz; görsel lisansı ve responsive/kullanılabilirlik kontrolü kayıtlıdır.

**Bağımlılık:** Gerçek ürün fotoğrafları veya kullanım hakkı olan görseller kullanıcı tarafından sağlanmalı/seçilmeli.

### 16. Son sistem doğrulaması — Kısmi — kalan yaklaşık 3–5 iş günü

**Mevcut (2026-11-27):** Tekrarlanabilir izole E2E koşucusu ve `atlas_e2e` DB koruması var. Alış PDF'si/fatura→lot stoku→COA/analiz→üretim tüketimi/aşaması→bitmiş lot kalite serbest bırakma→satış→stok düşümü→kısmi iade akışı 40 migration'lı temiz PostgreSQL'de geçti. Mükerrer satış/iade, yetersiz stok ve fazla iade negatif/tekrar kontrolleri, maliyet snapshot'ı, ortak süre bazlı gider, traceability ve audit de senaryoda. Toplam **4 suite / 31 E2E testi** geçti; tüm migration'lar disposable DB'ye uygulandı, konteyner sonrasında kaldırıldı. E2E sırasında bulunan iade trigger `RECORD` hatası yeni migration'da giderildi. Bu, temiz izole otomasyon kanıtıdır; canlı DB'ye yeni migration uygulandığı veya kullanıcıların tarayıcıda kabul ettiği anlamına gelmez.

**Kalan işler:**

- Alış faturası → lot kabulü/karantina → COA/analiz → kalite onayı → üretim aşamaları ve tüketimi → bitmiş ürün lotu → satış/fatura → iade/ters stok hareketi senaryosunu çalıştır.
- Her aşamada bakiye, miktar, fiyat/vergi, maliyet, fabrika, aktör ve audit kaydını karşılaştır.
- Mükerrer API isteği, yarışan stok işlemi, yetkisiz rol, yanlış fabrika ve dosya hatası negatif senaryolarını ekle.
- Temiz Windows kurulumu ve backup restore sonrası aynı zincirin en az bir smoke kabulini yap.
- Disposable senaryoyu gerçek Admin/mesul müdür/depo/kalite/üretim tarayıcı akışıyla tekrar doğrula; çoklu fabrika izolasyonu ve yarışan stok yazımı ek kabul kapsamıdır.
- Yeni 40. migration'ı canlıya ancak güncel şifreli yedek/geri yükleme yolu ve migrate status doğrulamasından sonra uygula.

**%100 kanıtı:** İzole test raporu; tüm ana ve negatif akışlar geçer; baş-son stok/maliyet/invoice/audit mutabakatı; gerçek fabrika/rol kabul sonucu; rollback/restore adımları, kullanılan migration/sürüm ve geri yüklenmiş çalışan uygulama kanıtı.

**Bağımlılık:** Satın alma, satış, bitmiş ürün lotu, stok ters hareketi ve maliyet modülleri önce tamamlanmalı.

## Uygulama sırası ve kapılar

### Kapı A — Güvenli kimlik, rol ve fabrika temeli

1. İzinli/ret rol matrisi ve kullanıcı tarayıcı kabulini bitir.
2. Fabrika seçme/yönetme ve fabrika bazlı rol atama akışını tamamla.
3. İki fabrikalı negatif izolasyon kanıtından önce ikinci fabrikayı açma.
4. Denetim olaylarını tüm yeni/var olan mutasyonlara kapsa.

**Kapı çıkış ölçütü:** Her API isteğinde aktif hesap, üyelik, rol ve fabrika kontrol ediliyor; ikinci fabrikanın verisi hiçbir sorgu/arama/dosya/API ile sızmıyor.

### Kapı B — Satın alma ve hammadde kabulü

1. Tedarikçi/fatura/satır/dosya modelini ve mükerrer fatura kontrolünü kur.
2. Mal kabulü fatura satırından lot ve stok hareketi oluştursun.
3. Yeni lot karantinada başlasın; COA/analiz onayı ile kullanılabilir olsun.
4. İptal/iade ters hareket ve maliyet bağını kaydet.

**Kapı çıkış ölçütü:** Alış faturası kaynaklı hammadde lotu ile COA, analiz, stok ve audit zinciri birbirine bağlı.

### Kapı C — Üretim, bitmiş lot ve maliyet

1. Üretim aşaması/duruş olaylarını ekle.
2. Gerçek üretim çıktısından bitmiş ürün lotu oluştur.
3. Hammadde tüketimini, lot maliyetini ve ortak gider dağıtımını mutabık kıl.
4. Hedef/gerçekleşen süre ve hat performansını güvenilir kaynaklardan hesapla.

**Kapı çıkış ölçütü:** Her bitmiş ürün lotu üretim batch'ine, girdilere, kaliteye, süreye ve hesaplanabilir birim maliyete bağlı.

### Kapı D — Satış, fatura, iade ve izlenebilirlik

1. Satış satırını bitmiş ürün lotuna bağla.
2. Kesin satışta idempotent stok düşümü uygula.
3. İptal/iade için silme yerine ters hareket üret.
4. Hammadde lotu ↔ bitmiş ürün lotu ↔ satış/iade sorgularını tamamla.

**Kapı çıkış ölçütü:** Satış ve iade hem lot hem miktar hem de maliyet/audit açısından başlangıç kaydına kadar takip edilebilir.

### Kapı E — Çalıştırma, yedek, offline ve kullanıcı kabulü

1. Windows kurulum ve simgeyle açılış akışını temiz ortamda doğrula.
2. Yedekleme ve gerçek restore tatbikatını yap.
3. Offline kapsam kararına göre güvenli okuma veya tam senkronizasyonu uygula.
4. Rol kullanıcılarıyla Türkçe görev turu yap.
5. Baştan sona zinciri izole E2E'de, ardından restore edilmiş temiz ortamda doğrula.

**Kapı çıkış ölçütü:** Operasyonlar yeniden kurulabilir, geri yüklenebilir, rol/fabrika sınırlarıyla güvenli ve kullanıcının günlük işi için anlaşılır.

## Tahmini efor ve bitiş aralığı

| İş alanı | Kaba efor |
|---|---:|
| Giriş/kullanıcı kabulü | 1–2 gün |
| Rol matrisi | 3–5 gün |
| Fabrika yönetimi/izolasyonu | 5–8 gün |
| Denetim kapsamı | 2–4 gün |
| İzlenebilirlik | 4–7 gün |
| Alış faturası/lot kabulü | 6–10 gün |
| Satış/fatura/iade | 7–12 gün |
| Stok reversalı/ledger | 3–5 gün |
| Parti maliyeti | 5–8 gün |
| Üretim aşama/duruş süreleri | 3–5 gün |
| Hat KPI | 3–5 gün |
| Windows masaüstü deneyimi | 2–4 gün |
| Offline kapsam/senkronizasyon | 8–15 gün |
| Yedek ve restore | 2–4 gün |
| Kullanılabilirlik ve Türkçe turu | 3–5 gün |
| Tam kabul zinciri | 3–5 gün |
| **Toplam yaklaşık** | **62–104 tam zamanlı mühendislik günü** |

Bu kaba tahmin, tek geliştiricinin tam zamanlı çalıştığını ve ürün kararlarının hızlı verildiğini varsayar. Yaklaşık 3–5 takvim ayına karşılık gelir; 25 Kasım 2026'dan sayınca **25 Şubat–25 Nisan 2027** aralığıdır. Kullanıcı kabulü, resmî fatura entegrasyonu, çevrimdışı kapsam, veri göçü ve yeni gereksinimler bu aralığı uzatabilir. Bu tarih taahhüt değildir.

## Karar ve kullanıcı girdisi gereken konular

1. **Fatura:** Kullanıcı resmi Türkiye e-Fatura/e-Arşiv entegrasyonunu seçti. Resmi sağlayıcı/integratör (ör. mevcut mali müşavir/ERP sözleşmesi), sandbox tenant/credential ve kesilecek belge türü henüz verilmedi; bu nedenle canlı fatura entegrasyonu tamamlanmış sayılamaz.
2. **Maliyet:** Kullanıcı ortak gideri aktif üretim süresine göre bölmeyi ve tek para birimini seçti; uygulama hazır. Finans ekibiyle kabul/kur dönüşüm kaynağı ve muhasebe kapanış akışı doğrulanmalı.
3. **Offline:** Kullanıcı offline işlem ve senkronizasyonu seçti. Hangi iş istasyonlarında bağlantı kesildiği ve hangi offline yazma işlemlerinin öncelikli olduğu saha keşfinde belirlenecek.
4. **Masaüstü:** Docker Desktop kullanıcı için kabul edilebilir bağımlılık mı, tek kurulumlu paket mi isteniyor?
5. **KPI:** Hedef çevrim hızı, kalite hata sınıfları, zamanında tamamlama ve iş güvenliği ölçüleri.
6. **Görseller:** Gerçek ürün fotoğrafları/kullanım hakları ve ürün başına hangi görselin kullanılacağı.

Bu kararlar gelene kadar güvenli varsayımla ilerlemek mümkün; ancak resmî fatura entegrasyonu, offline yazma ve maliyet dağıtımı ürün kabulini etkilediği için %100 kapısında açık kalır.

## Bir sonraki somut geliştirme adımı

Sıradaki kapı mevcut fabrika seçimi/üyelik yönetiminin iki fabrikalı negatif izolasyon kabulidir; bu geçmeden ikinci fabrika açılmamalı. Ardından alış faturası → üretim lotu ve süre → maliyet → satış/iade izlenebilirlik zinciri gerçek kullanıcı/rol akışıyla tamamlanmalı. Offline, yedek/restore ve temiz Windows kurulum kabulü de son E2E kapısına bağlanmalı.
