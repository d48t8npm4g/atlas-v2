# Atlas — İlerleme Notları

Son güncelleme: 2026-11-01

## Bu oturumda devam edilenler

- Backend `localhost:3001`, frontend `localhost:3000` geliştirme sunucuları başlatıldı. Backend Nest uygulaması tüm modüllerini ve API rotalarını kaydedip başarıyla açıldı; frontend TypeScript kontrolü temiz.
- Aktif dashboard gerçek envanter ve üretim API verilerini kullanıyor. Hiçbir yerde kullanılmayan eski dashboard prototipleri sahte stok/üretim rakamları ve AI çevrimiçi mesajı gösteriyordu; bu yanıltıcı kaynak dosyaları kaldırıldı.
- Frontend takılmış Next.js süreci yeniden başlatıldı; Cursor tarayıcısında Atlas giriş ekranı ve ayrı sekmede backend kök sağlık yanıtı (`status: Running`) açıldı.
- Backend üretim derlemesi ve frontend TypeScript kontrolü başarılı.
- Yerel Docker daemon erişimi bu oturumun terminalinden sağlanamadı; ayrıca `backend/.env` içinde Compose'un zorunlu tuttuğu `POSTGRES_PASSWORD` ayarı yok. Bu nedenle veritabanı başlatılamadı. Backend kök sağlık adresi çalışıyor, ancak veritabanına bağlı ekran/işlemler ve oturumlu E2E akışı doğrulanamadı.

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
- Docker Compose dağıtım profiline kalıcı COA volume’u, health check ve API’den önce çalışan tek seferlik migration servisi eklendi; Compose yapılandırması doğrulandı.
- `atlas-backend:local` API imajı ve `atlas-migrator:local` migration imajı oluşturuldu. Runtime imajında Prisma Client ve yazılabilir COA dizini var; Prisma CLI/config zinciri ve kaynak dosyaları runtime katmanından çıkarıldı.
- Multer ve js-yaml güvenli sürümlere kilitlendi. Migration imajında kalan üç yüksek Prisma CLI uyarısını kaldırmak için Prisma 7 ana sürüm geçişi gerekiyor; API runtime imajı bu CLI paketlerini içermiyor.
- `start:prod` komutu gerçek Nest derleme çıktısı olan `dist/src/main.js` yoluna düzeltildi.
- `git diff --check` başarılı; yalnızca mevcut satır sonu uyarıları görüldü.
- 2026-11-01 tarihinde sayfa rotaları (`/dashboard`, `/raw-materials`, `/production`, `/quality`, `/warehouse`, `/settings/audit`) ve backend kök adresi HTTP 200 döndü.
- Oturumsuz tarayıcı `/dashboard` isteğinde `/?returnTo=%2Fdashboard` adresine yönlenir. Bu beklenen giriş korumasıdır; giriş yaptıktan sonra Dashboard açılır.

## Sıradaki işler

- E-posta tabanlı hesap kurtarma için posta sağlayıcısı/SMTP yapılandırması henüz yok; şu an yönetici geçici parola akışı kullanılabilir.
- Gerçek kullanıcı oturumuyla ana ekranları ve COA yükleme/indirme akışını uçtan uca gözden geçir.
- Yerel `.env` için doğru PostgreSQL parolasını ayarla ve Docker Desktop/yerel PostgreSQL erişimini aç; migration durumunu ve veritabanına bağlı akışları doğrula, sonra oturumlu tarayıcı incelemesini tamamla.
