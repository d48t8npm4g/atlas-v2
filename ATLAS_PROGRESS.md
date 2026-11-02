# Atlas — İlerleme Notları

Son güncelleme: 2026-11-02

## Bu oturumda devam edilenler

- Giriş sorunu sırasında Docker Desktop kapalıydı; PostgreSQL ve API container'ları bu nedenle erişilemiyordu. Docker Desktop yeniden açıldı; ikisi de `healthy`. Frontend sandbox içinde çalıştığı için Windows tarayıcısına erişmiyordu; host üzerinde yeniden başlatıldı. `http://localhost:3000/` ve `http://localhost:3001/health` HTTP 200. Son parola sıfırlama audit kaydı mevcut; parola içeriği okunmadı.

- Giriş ekranı GET ile form gönderimini engelleyecek şekilde güncellendi; eski URL'de kalan e-posta/parola query parametrelerini açılır açılmaz adres çubuğundan temizliyor.
- SMTP'siz yerel kurtarma için yalnızca aktif ADMIN hesabına izin veren, yeni parolayı yıldızlı terminal girdisiyle alan `npm run admin:password:reset` komutu eklendi. Oturumları iptal ediyor ve CLI kurtarma denetim kaydı yazıyor.

- Parola kurtarma akışı eklendi: herkese aynı yanıtı dönen ve e-posta/IP bazında sınırlandırılan istek endpoint'i, SHA-256 hash'i dışında token saklamayan 30 dakikalık tek kullanımlık reset bağlantısı, başarıda oturumları iptal etme ve denetim kaydı.
- SMTP ile teslim için yapılandırılabilir `MailService` eklendi. Kimlik bilgileri yalnızca yerel ortam değişkenlerinde tutuluyor; SMTP yoksa API kullanıcı varlığını açığa çıkarmadan genel yanıt dönüyor. Frontend'de `/forgot-password` ve `/reset-password` sayfaları giriş ekranına bağlandı.
- Veritabanına `PasswordResetToken` tablosu için geriye uyumlu migration eklendi. Kod derleme ve canlı migration doğrulamaları henüz yapılacak.
- `PasswordResetToken` migration'ı mevcut Atlas PostgreSQL veritabanına uygulandı; Prisma 11 migration'ı güncel buldu. Yeni backend/migrator Docker imajları oluşturulup API yenilendi; production bağımlılık audit'i 0 açık bildirdi.
- Backend Nest build ve TypeScript kontrolü, frontend TypeScript ve değişen dosyaların ESLint kontrolü başarılı. `/`, `/forgot-password`, `/reset-password` ve `/health` HTTP 200; oturumsuz parola kurtarma isteği HTTP 202 ile genel yanıt döndürüyor. Test paketi çalıştırılmadı.

- Backend `localhost:3001`, frontend `localhost:3000` geliştirme sunucuları başlatıldı. Backend Nest uygulaması tüm modüllerini ve API rotalarını kaydedip başarıyla açıldı; frontend TypeScript kontrolü temiz.
- Aktif dashboard gerçek envanter ve üretim API verilerini kullanıyor. Hiçbir yerde kullanılmayan eski dashboard prototipleri sahte stok/üretim rakamları ve AI çevrimiçi mesajı gösteriyordu; bu yanıltıcı kaynak dosyaları kaldırıldı.
- Frontend takılmış Next.js süreci yeniden başlatıldı; Cursor tarayıcısında Atlas giriş ekranı ve ayrı sekmede backend kök sağlık yanıtı (`status: Running`) açıldı.
- Backend üretim derlemesi ve frontend TypeScript kontrolü başarılı.
- PostgreSQL 17 `atlas-postgres` container'ı zaten çalışıyordu; `prisma migrate status` 10 migration'ın tamamının uygulanmış olduğunu doğruladı.
- `GET /health` eklendi; `SELECT 1` ile veritabanı bağlantısını denetliyor, bağlantı yoksa 503 dönüyor. Docker Compose API health check'i bu endpoint'i kullanıyor. Canlı endpoint `200` ve `database: connected` döndürdü.
- Giriş ekranı yüklenirken `/health` kontrolü yapıp backend/veritabanı durumunu gösteriyor; kontrol 5 saniyede zaman aşımına uğruyor ve bileşen kapanınca iptal ediliyor.
- Backend üretim derlemesi, frontend TypeScript kontrolü ve Compose YAML kontrolü başarılı.
- PostgreSQL 17 aynı adsız volume korunarak Compose yönetimine taşındı; mevcut API ve DB portları yalnızca `127.0.0.1`'e bağlı.
- Compose volume'u `ATLAS_POSTGRES_DATA_VOLUME` ile seçiliyor; yerel `.env` mevcut veritabanı volume'una yönlendirildi. `backend/.env` Git dışı kalıyor; doğru parola, Docker URL ve iki yerel CORS origin'i ayarlı.
- Migrator servisi 10 migration'ı başarıyla doğruladı/uyguladı. API ve PostgreSQL container'ları Compose'ta `healthy`; `/health` canlı veritabanından `connected` döndürüyor.
- Prisma CLI ve `@prisma/client` sürümleri `6.19.3` olarak sabitlendi; önceki istemci/CLI sürüm farkı giderildi. Client yeniden üretildi, backend üretim derlemesi ve 10 migration için `prisma migrate status` başarılı oldu. Compose API ve migrator imajları yeniden oluşturuldu; migration container'ı tamamlandı ve API yeniden başlatıldı.
- Backend Prisma ORM `7.10.1`'e yükseltildi: yeni `prisma-client` generator'ı, özel ve Git dışı client çıktı yolu, Prisma config datasource URL'i, ESM import yolları ve PostgreSQL `@prisma/adapter-pg` bağlantısı ayarlandı. Admin oluşturma komutu `tsx` ile çalışacak şekilde uyarlandı; connection pool zaman aşımı/idle değerleri önceki davranışa yakın tutuldu.
- Prisma 7 geçişi veritabanı şemasını değiştirmedi. Prisma 7 migrate status mevcut 10 migration'ın güncel olduğunu gösterdi; Compose migrator başarıyla tamamlandı, Prisma 7 API ve PostgreSQL `healthy`, `/health` `database: connected` döndürüyor. Üretim arama endpoint'i oturumsuz istek için beklenen `401` verdi; frontend `localhost:3000` HTTP 200.
- Güncel Prisma 7 lockfile'ına güvenlik güncellemeleri uygulandı; `brace-expansion@1.1.x` yamalı `1.1.21` sürümüne override edildi. `npm audit --omit=dev` ve Docker runtime audit'i 0 açık gösteriyor. Tam geliştirme bağımlılık ağacında yüksek/kritik uyarı kalmadı; 34 düşük/orta seviye advisory için ayrı değerlendirme gerekiyor.
- Üst çubuk sayfa başlıkları `/settings/audit` için `Audit Log`, `/settings/users` için `User Management`, `/settings/account` için `My Account` ve diğer ayarlar rotaları için `Settings` gösterecek şekilde tamamlandı. Frontend TypeScript ve ilgili ESLint kontrolleri geçti.
- Üst bardaki işlevsiz arama alanı gerçek Atlas aramasına dönüştürüldü: hammaddelerde ad/lot/tedarikçi, üretimde parti no/ürün adına göre debounced sonuçlar geliyor; sonuçlar klavyeyle seçilebiliyor. Üretim arama endpoint'i oturum koruması altında ve en fazla 6 kayıt döndürüyor.
- Arama değişikliğinden sonra backend derlemesi, frontend TypeScript ve ilgili ESLint kontrolleri başarılı. Yenilenen API ve PostgreSQL Compose'ta `healthy`; `/health` veritabanını `connected` bildiriyor. Arama endpoint'i oturumsuz istekte beklenen `401` yanıtını veriyor; frontend `localhost:3000` HTTP 200.
- Frontend `localhost:3000` HTTP 200 veriyor; Cursor önizlemesinde giriş ekranı sunucu/veritabanı durumunu “connected” gösteriyor. Backend `localhost:3001` HTTP 200 veriyor.
- Parola kurtarma sayfaları ve anonim istek endpoint'i yeni backend ile yerel HTTP üzerinden kontrol edildi; gerçek SMTP ayarları olmadığı için e-posta teslimatı henüz doğrulanmadı.
- Giriş ekranındaki “Check again” düğmesi, ilk bağlantı kontrolü başarısızsa sayfayı yenilemeden health kontrolünü yeniden çalıştırıyor.
- Geçiş öncesi `atlas-postgres-loopback` ve eski `atlas-postgres-preserved` container'ları silinmeden durduruldu; geri dönüş için korunuyor. COA host dizininde dosya yoktu; Compose kalıcı COA volume'unu oluşturdu.
- Gerçek kullanıcı girişi ve COA yükleme/indirme uçtan uca akışı henüz doğrulanmadı.

## Tamamlananlar

### Erişim ve hesap güvenliği

- ADMIN, OPERATOR ve VIEWER rolleri API tarafında korunuyor; görüntüleyici için yazma kontrolleri arayüzde de gizli.
- Oturum açmayan kullanıcılar giriş ekranına yönlendiriliyor ve girişten sonra istedikleri sayfaya geri dönüyor.
- Başarısız giriş denemeleri e-posta ve IP bazında sınırlandırılıyor.
- Yönetici kullanıcı oluşturabilir, rol atayabilir ve hesabı devre dışı bırakıp yeniden etkinleştirebilir.
- Yönetici başka bir kullanıcıya geçici parola atayabilir. Eski oturumlar iptal edilir; kullanıcı parolasını değiştirene kadar backend, profil ve parola değiştirme dışındaki erişimleri reddeder.
- Kullanıcı kendi parolasını değiştirebilir. Parola değişikliği mevcut oturumları geçersiz kılar; hesap kapatıldığında da eski oturumlar çalışmaz.
- Değişiklikler için yönetici denetim kaydı tutuluyor; Audit Log ekranı 25 kayıt/sayfa gösteriyor ve toplam kayıt sayısını sunuyor.
- Başlangıç yöneticisi oluşturma komutu mevcut.

### Stok, üretim ve kalite

- Rezerve stok, üretim durum geçişleri ve arşivlenen hammadde akışı uygulanmış durumda.
- COA kayıtları yönetici onayına tabi; süresi geçmiş COA için detay ekranında uyarı gösteriliyor.
- Süresi geçmiş COA’lı lot üretimde kullanılamıyor, stok çıkışı yapılamıyor ve yeni rezervasyona alınamıyor.
- COA kaydına PDF, PNG veya JPEG eklenebiliyor (en fazla 10 MB). Dosya içerik imzası doğrulanıyor ve indirme oturum gerektiriyor.
- COA dosya dizini `COA_UPLOAD_DIR` ile ayarlanabilir; varsayılan dizin backend içindeki `uploads/coa` klasörüdür ve Git’e eklenmez.
- Compose dağıtım profili backend’i `atlas_coa_data` kalıcı volume’una bağlar ve API/veritabanı portlarını yerel makineye sınırlar.
- Depo ekranı son hareketleri tek API isteğiyle alıyor; kalite ekranında sayfalama var (25 kayıt/sayfa).
- Ana sayfalar erişilebilir: `/dashboard`, `/raw-materials`, `/production`, `/quality`, `/warehouse`, `/settings/account`.

## Son doğrulama

- Backend derlemesi başarılı.
- Frontend TypeScript kontrolü başarılı.
- Audit Log sayfalaması eklendikten sonra backend derlemesi ve frontend TypeScript kontrolü tekrar başarılı.
- Yönetici geçici parola akışı eklendi; şema değişikliği yerel veritabanına uygulandı, backend derlemesi ve frontend TypeScript kontrolü başarılı.
- Prisma CLI ve istemci `6.19.3` sürümünde eşitlendi; client generate, backend build, frontend `tsc --noEmit` ve migration durumu kontrolleri başarılı.
- Docker Compose dağıtım profiline kalıcı COA volume’u, health check ve API’den önce çalışan tek seferlik migration servisi eklendi; Compose yapılandırması doğrulandı.
- `atlas-backend:local` API imajı ve `atlas-migrator:local` migration imajı oluşturuldu. Runtime imajında Prisma Client ve yazılabilir COA dizini var; Prisma CLI/config zinciri ve kaynak dosyaları runtime katmanından çıkarıldı.
- Multer ve js-yaml güvenli sürümlere kilitlendi. Prisma 7 sonrası production API imajı Prisma CLI ve derleme araçlarını içermiyor; runtime bağımlılık audit'i temiz.
- `start:prod` komutu gerçek Nest derleme çıktısı olan `dist/src/main.js` yoluna düzeltildi.
- `git diff --check` başarılı; yalnızca mevcut satır sonu uyarıları görüldü.
- 2026-11-01 tarihinde sayfa rotaları (`/dashboard`, `/raw-materials`, `/production`, `/quality`, `/warehouse`, `/settings/audit`) ve backend kök adresi HTTP 200 döndü.
- Oturumsuz tarayıcı `/dashboard` isteğinde `/?returnTo=%2Fdashboard` adresine yönlenir. Bu beklenen giriş korumasıdır; giriş yaptıktan sonra Dashboard açılır.

## Sıradaki işler

- Canlı parola kurtarma e-postası için dağıtım ortamına gerçek SMTP ayarlarını ekle ve sağlayıcıdan teslimatı doğrula.
- Gerçek kullanıcı oturumuyla ana ekranları ve COA yükleme/indirme akışını uçtan uca gözden geçir.
- Geliştirme bağımlılık ağacındaki 34 düşük/orta seviye advisory'yi major Nest/Jest yükseltmeleri yapmadan gözden geçir.
