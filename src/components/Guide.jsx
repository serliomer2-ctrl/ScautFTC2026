import React, { useMemo, useState } from 'react';

/**
 * Uygulama içi Kullanım Kılavuzu. Herkese açıktır (scouter / üye / mentör).
 * Not: Yönetici hesabı ve şifre görüntüleme gibi konular burada YOKTUR.
 */
const SECTIONS = [
  {
    id: 'kurulum', t: '📲 Kurulum', body: [
      ['Telefona ekleme', 'Chrome (Android) veya Safari (iPhone) ile scout.serli.net adresini açın. Android: ⋮ → “Ana ekrana ekle”. iPhone: Paylaş → “Ana Ekrana Ekle”. Sonra ana ekrandaki simgeden açın.'],
      ['Çevrimdışı çalışır', 'İlk açılışta internet gerekir; uygulama kendini cihaza kaydeder. Sonra salonda internet olmasa da açılır. Kamera ve QR için adres https ile açılmalıdır.'],
      ['Güncelleme', 'Yeni sürüm, cihaz internete bağlıyken uygulamayı kapatıp açınca kendiliğinden gelir.'],
    ],
  },
  {
    id: 'hesap', t: '👤 Hesap ve giriş', body: [
      ['Kayıt', 'İlk kez: “✨ Kayıt Ol” → Ad Soyad, kullanıcı adı/e-posta ve şifre (en az 8 karakter). Gözlemci adınız bu hesaptan otomatik alınır.'],
      ['Giriş', 'Hesabınız varsa “🔑 Giriş Yap”. Yeni telefonda girince takımınız ve odalarınız geri gelir.'],
      ['Şifre değiştirme', '⚙ Ayarlar → 🔒 Şifre Değiştir. İnternet gerekir; değişince diğer cihazlardaki oturum kapanır.'],
    ],
  },
  {
    id: 'takim', t: '🏁 Takım kurma ve katılma', body: [
      ['Takım oluşturmak (mentör)', '“🏁 Takım Oluştur” → FTC numarası ve takım adı. Benzersiz bir davet kodu üretilir (ör. 19452-A8F2-K7QX). Kodu yalnızca ekibinize verin.'],
      ['Katılmak (üye)', '“🔑 Takıma Katıl” → mentörden aldığınız kodu girin (büyük/küçük harf fark etmez).'],
      ['Roller', 'Mentör: görev atar, üye çıkarır, üyeyi mentör yapar. Üye: maç/pit verisi girer, görev alır/devreder. Bir takımda birden fazla mentör olabilir.'],
      ['Davet kodunu bulmak', '⇄ Alan → takım kartı → Kopyala, ya da Görevler → Mentör → Üyeler.'],
    ],
  },
  {
    id: 'alanlar', t: '🗂️ Çalışma alanları', body: [
      ['🏠 Takım alanı', 'Davet koduyla girilir. Yalnızca takımınız görür (şifreli). Günlük çalışmanın yeri.'],
      ['🤝 Ortak oda', 'ROOM- koduyla girilir. İttifak partnerleriyle seçtiğiniz veriyi birleştirmek için.'],
      ['🏟 V1 turnuva odası', 'Ada göre girilen eski, şifresiz oda. Hassas veri koymayın.'],
      ['Alan değiştirme', '⇄ Alan → istediğiniz karta dokunun. Bir kez girdiğiniz alan listede kalır; kod tekrar sorulmaz.'],
    ],
  },
  {
    id: 'arayuz', t: '🧭 Ekran düzeni ve roller', body: [
      ['Üst başlık', 'Alan adı · rol düğmesi (📝 Scouter / 🧠 Master) · ⚙ Ayarlar · ⇄ Alan · 🔄 Senkronize Et ve durum noktası.'],
      ['Alt menü', '📝 Scout (Maç/Detaylı/Pit) · ✅ Görevler · 📡 Sync/QR · 🏆 Takımlar · 🧠 Strateji.'],
      ['📝 Scouter / 🧠 Master', 'Scouter veri girer. Master ayrıca Takımlar ve Strateji sekmelerini görür, QR toplar. Rolü başlıktaki düğmeyle değiştirirsiniz; cihaza özeldir.'],
    ],
  },
  {
    id: 'maconcesi', t: '▶️ Maç öncesi', body: [
      ['Robotu seçmek', '📝 Scout → ⚡ Maç → maç numarası (14 veya Q14). Program yüklüyse 4 robot kart olarak gelir; izleyeceğinize dokunun. Yoksa takım numarasını yazıp Kırmızı/Mavi seçin. ▶ Maçı Başlat.'],
      ['Turnuva programı', 'Strateji → Simül. → Turnuva Programı: sezon + etkinlik kodu. İnternet varken bir kez yükleyin; cihazda saklanır.'],
      ['Yarım kalan maç', 'Telefon/uygulama kapanırsa veri kaybolmaz; açınca “Devam / Sil” sorulur.'],
      ['Pratik maçları', 'Maç numarasının altındaki “🧪 Pratik (P)” seçilirse 3 yazınca P3 olur (PR3, Pratik 3, Antrenman 3 de tanınır). Pratik kayıtları listede “🧪 Pratik” diye görünür ve istatistiklere varsayılan olarak katılmaz; Strateji/Takımlar ekranının üstündeki “Pratikleri kat” ile katılabilir. Yalnızca pratik verisi olan takımlar yine listede görünür. FTCScout pratik maçlarını yayımlamaz.'],
    ],
  },
  {
    id: 'macekrani', t: '⏱ Maç ekranı', body: [
      ['Fazlar', 'AUTO → TELEOP → ENDGAME kendiliğinden ilerler. Saate dokununca durur/yeniden başlar. Ekran kaydırmadan sığar.'],
      ['Skor', '+ her skorda bir kez. TeleOp’ta döngü süresi kendiliğinden ölçülür.'],
      ['Cezalar', '🟨 Minor / 🟥 Major: yanlış basışa karşı 0,6 sn basılı tutun. Kısa dokunuş sayılmaz.'],
      ['Geri al / bitir', '↶ Geri Al son basışı geri alır. ✅ Bitir → özet (boş alanlar hatırlatılır) → onay → Master’a okutulacak QR açılır.'],
    ],
  },
  {
    id: 'detayli', t: '📝 Detaylı form', body: [
      ['Ne işe yarar', 'Maç ekranıyla aynı kaydı doldurur; maçtan hemen sonra eksikleri tamamlamak için.'],
      ['Saha haritası', 'Başlangıç ve skor noktalarını işaretleyin; bölge (Hive, Loading Zone, Garden) kendiliğinden algılanır. Noktalar ısı haritasına ve sinerji analizine gider.'],
      ['Döngü, ceza, etiket', 'Döngü ölçer ortalama/en iyi süreyi verir; cezalar Net Katkı’ya girer; hızlı etiketler profilde uyarıya dönüşür.'],
    ],
  },
  {
    id: 'pit', t: '🔧 Pit incelemesi', body: [
      ['Kayıt', '📝 Scout → 🔧 Pit → ➕ Yeni Pit İncelemesi. Takım no/ad, fotoğraf (otomatik küçültülür), şasi, motor, odometri, otonom rotaları, notlar.'],
      ['🎤 Sesle yazdırma', 'Not kutusunun altında. Dil seçip konuşun; yazıya döker (Chrome’da internet gerekir).'],
      ['🛠 Garaj durumu', 'Yedek bol / yeni kod / motor ısınması / bakımda gibi rozetler; brifinge uyarı olarak düşer. Her takıma tek pit kaydı tutulur.'],
    ],
  },
  {
    id: 'senkron', t: '🔄 Senkronizasyon', body: [
      ['Nasıl çalışır', 'Her kayıt önce cihazda kuyruğa girer (internet olmasa da kaybolmaz), internet gelince ~45 sn’de bir ya da 🔄 ile gönderilir. Herkes aynı anda kaydedebilir; kimse kimsenin kaydını ezmez.'],
      ['Durum noktası', '🟢 Güncel: her şey bulutta. 🟡 N işlem bekliyor: kayıtlar cihazda. 🔴 Çevrimdışı/hata: internet yok; kayıtlar güvende, birazdan tekrar denenir.'],
    ],
  },
  {
    id: 'etkinlik', t: '🔔 Ekip etkinliği ve renkler', body: [
      ['Ne zaman bildirim gelir?', 'Aynı takımda (ya da ortak/turnuva odasında) biri maç veya pit kaydı ekleyince, düzenleyince, silince, gözlemleri birleştirince ya da görev atayıp tamamlayınca alandaki herkese bildirim gider.'],
      ['Renkler', 'Her kişinin sabit bir rengi vardır. Bildirim kartının kenarı, işi yapan kişinin rengindedir; kimin yaptığı bir bakışta anlaşılır. 🔔 akışının üstünde kimin hangi renk olduğu yazar.'],
      ['Nerede görünür?', 'Yeni bildirimler ekranın üstünde birkaç saniye görünür; üstte 🔔 düğmesindeki kırmızı sayı okunmamış bildirimlerdir. 🔔 ile son 14 günün tüm akışı açılır.'],
      ['Toplu işlemler', 'Birleştirme ya da içe aktarma gibi art arda yapılan işlemler tek bildirimde toplanır.'],
      ['Ne zaman ulaşır?', 'Bildirim senkronizasyonla gelir: uygulama açıkken birkaç saniye–1 dakika içinde. Uygulama kapalıyken telefona bildirim gönderilmez; açınca 🔔’da görünür.'],
    ],
  },
  {
    id: 'qr', t: '📷 QR ve metin kodu', body: [
      ['Scouter', 'Maç bitince QR açılır. Sonra: Sync/QR → 📤 Master’a Okut (Önceki/Sonraki ile bekleyen maçlar).'],
      ['Master', 'Sync/QR’da kamera açık kalır; her okumada bip/titreşim/yeşil çerçeve. 6 telefon ~3 sn’de.'],
      ['Yedek metin kodu', 'Işık yüzünden QR okunmazsa 📋 Hızlı Metin Kodu: Kod Oluştur → paylaş; Master: Kodu Birleştir → yapıştır. Özel alanlarda bu kod şifrelidir.'],
    ],
  },
  {
    id: 'dogrulama', t: '🧪 Çift gözlem doğrulama', body: [
      ['Ne zaman', 'Aynı maçta aynı robotu iki kişi izlediyse. Yer: Master → Sync/QR → 🧪 Veri Doğrulama.'],
      ['Karar', 'Uyum %90+ ise otomatik “Doğrulanmış”. Altındaysa farklar gösterilir; ⚖ Ortalamasını Al ya da 1./2. Kaydı Seç. Karar herkese senkronize olur.'],
      ['Birleştirmeyi geri alma', '“Ortalamasını Al” ile birleştirilen kayıt 🔗 “birleştirildi” rozetiyle görünür. Takım mentörü veya yönetici, kaydı açıp “🔗 Ayır” ile iki ayrı kayda geri dönebilir.'],
    ],
  },
  {
    id: 'takimlar', t: '🏆 Takımlar (Master)', body: [
      ['Görünümler', '☰ Liste (tahmini puan sırası, arama) · ▦ Galeri (pit fotoğrafı, ceza rozetleri) · 🔥 Isı haritası.'],
      ['Takım profili', 'Fotoğraf, maç sayısı, ortalama puan ve Net Katkı; otonom/teleop/endgame dağılımı; uyarı rozetleri; telemetri (aktiflik %, ölü süre); maç maç grafik ve notlar.'],
      ['📡 Sezon geçmişi', 'Bir takımın profilini açınca altta FTCScout kartı çıkar: takımın adı/şehri, sezondaki dünya OPR sıralaması (toplam, otonom, TeleOp, Endgame) ve katıldığı diğer turnuvalardaki sıra, G-M-B ve OPR. Turnuva başlamadan rakipleri tanımak için kullanın; 6 saatte bir kendiliğinden yenilenir.'],
      ['📡 FTCScout canlı', 'Strateji → 📺 Yayın ekranının başında: etkinlik kodunu girip Getir’e basın, “Canlı takip”i açın (30 sn / 1 dk / 2 dk). Resmi skorlar FTCScout’tan gelir; telefonda da çalışır, yayın gerekmez. Sıradaki maç ve geri sayım, bizim sıradaki maçımız, yeni gelen sonuçlar ve son sonuçların puan dökümü (otonom, TeleOp, ceza, bonus RP) görünür. Yayından okunan skorlar resmi sonuçla karşılaştırılır; farklı olanları “🔁 resmi sonuçla düzelt” ile tek dokunuşta düzeltebilirsiniz.'],
      ['📺 Yayından sonuç', 'Strateji → 📺 Yayın (bilgisayarda Chrome/Edge): YouTube ya da Twitch linkini yapıştırın, ▶ Yakalamayı başlat deyip açılan pencerede bu sekmeyi paylaşın. Bir kez, karenin üzerinde maç adı, kırmızı skor, mavi skor ve süre yazılarının etrafına kutu çizin (🔍 Test oku ile kontrol edin). ▶ Okumayı başlat: skor tablosu bu cihazda yazı tanıma ile okunur, yapay zekâ ya da ücret yoktur. Süre 0:00 olup skor sabitlenince ya da maç adı değişince sonuç kaydedilir, herkese senkronlanır ve takım profillerindeki Resmi Maç Kaydı’nda “📺 yayından” olarak görünür. Gerekirse sonucu elle de kaydedebilirsiniz. Yayını büyük izlemek için “↗ Yayını yeni sekmede aç”a basın: yayın kendi sekmesinde açılır, “Yakalamayı başlat”ta o sekmeyi seçince skorlar oradan okunur; “⤓ Buraya geri al” ile uygulamaya döner.'],
      ['📋 Resmi maç kaydı', 'Takım profilinin altında: o takımın etkinlikteki bütün resmi maçları FTCScout’tan otomatik listelenir (sonuç, skor, partner, rakip, oto/TeleOp puanı, robot bazlı park/çıkış). Canlı takip açıkken kendiliğinden güncellenir. Bu liste scouting istatistiklerine karışmaz; robotları izleyerek kayıt girmeye devam edin.'],
      ['🤖 Takım gezgini', 'Takımlar → 🏟 Gezgin → 🤖 Takım: etkinlik kodu gerekmez. Takım numarasını yazıp Getir’e basın (bizim takım hazır gelir). Takımın adı, okulu, şehri, dünya OPR sıralaması, sezondaki toplam G-M-B ve puanları, katıldığı bütün etkinlikler ve her etkinlikteki bütün maçları gelir. Maça dokununca skor dökümü ve videosu açılır; etkinlik adına dokununca o etkinliğin bütün takımları ve maçları açılır. Etkinliklerin YouTube yayını kendiliğinden aranır.'],
      ['📈 Takım ayrıntıları', '🤖 Takım sayfasında: 📈 maç puanları grafiği (ortalama, ortanca, en yüksek, gelişim; çubuğa dokununca maç açılır), 📊 puan katkısı (takımın oto/TeleOp ve her puan kalemindeki tahmini katkısı, sezon ortalaması ya da etkinlik seçerek), 🤝 en çok birlikte oynadığı takımlar ve ⚔️ en çok kaybettiği rakipler, 🏅 bütün sezonlardaki ödülleri, 🗓 geçmiş sezonları (etkinlik, G-M-B, en iyi sıra, dünya OPR) ve ⚖️ başka bir takımla karşılaştırma (aynı maçlarda birlikte/karşı karşıya sonuçlarıyla). Üstten sezon seçilebilir; ☆ ile takımı favorilere ekleyin, favoriler ve son bakılanlar numara kutusunun altında çıkar.'],
      ['🔮 Maç tahmini', 'Bir maça dokununca OPR’a göre tahmini skor ve kazanma ihtimali görünür; oynanmış maçlarda beklenenle gerçekleşen karşılaştırılır (✓ tahmin tuttu / ✗ sürpriz sonuç). 🤖 Takım sayfasındaki ⏭ Sıradaki maçlar listesi partneri, rakipleri, kaç dakika kaldığını ve kazanma ihtimalini gösterir. 📤 Paylaş takımın sezon özetini paylaşır ya da panoya kopyalar.'],
      ['📈 Etkinlik istatistikleri', '🏟 Etkinlik → 📈 İstatistik: en yüksek skor, otonom ve TeleOp rekorları, ortalama ittifak puanı, en yakın ve en farklı maç, OPR tahmininin bu etkinlikteki isabeti, en yüksek OPR / otonom / TeleOp takımları ve 🔮 Maç tahmincisi (istediğiniz 2+2 takımı seçip sonucu görün – ittifak seçimi öncesi “bu takımla birleşirsek?” için).'],
      ['🏅 Etkinlik ödülleri', '🏟 Etkinlik → 🏅 Ödüller: şampiyon ve finalist ittifaklar, Inspire ve diğer jüri ödülleri; takıma dokununca sayfası açılır.'],
      ['🏟 Etkinlik gezgini', 'Takımlar → 🏟 Gezgin → 🏟 Etkinlik: etkinlik kodunu girip Getir’e basın. 👥 Takımlar listesinde FTCScout sırası, G-M-B, OPR ve takım logoları görünür; bir takıma dokununca adı, okulu, şehri, çaylak yılı, dünya OPR sıralaması, sezondaki diğer etkinlikleri ve bu etkinlikteki maçları açılır (scouting verimiz varsa “📝 Bizim scouting verimiz” ile profiline geçilir). Bir maça dokununca ittifaklar, skor dökümü ve maçın videosu gelir.'],
      ['📹 Maç videoları', 'FTC yayınları gün boyu tek parça. Etkinliği açınca uygulama YouTube’da yayını kendiliğinden arar (FTCScout’taki resmi link, ekibin yayın linki ve etkinlik adı) ve yayının başlama saatinden bütün maçların videodaki yerini hazırlar; 🏟 Etkinlik → 📹 Video’daki “🔎 YouTube’da otomatik bul” ile tekrar aratabilirsiniz. Bulunamazsa elle bir kez ayar yapılır: YouTube’da bir maçın başladığı anda durdurun, Paylaş → “Başlangıç zamanı” ile linki kopyalayıp yapıştırın ve o maçı seçip kaydedin. Diğer bütün maçların videodaki yeri FTCScout’taki gerçek başlama saatlerinden hesaplanır; maça dokununca video o maçın 10 saniye öncesinden başlar. Biraz kaymışsa maç ekranındaki “⏪ 5 sn / 5 sn ⏩” ile bütün maçları birlikte düzeltin. Her gün için ayrı yayın eklenebilir; ayar ekipçe paylaşılır.'],
      ['📡 Gerçek', 'Takımlar → 📡 Gerçek: bizim scouting puanlarımız ile FTCScout resmi OPR’ı yan yana. Sıralama uyumu yüzdesi, olduğundan iyi (▲ fazla) ya da zayıf (▼ az) gördüğümüz takımlar ve her gözlemcinin ortalama sapması (Gözlemci eğilimi). Altta 🔎 Maç kaydı doğrulama: programla eşleşen kayıtlarda takım o maçta yoksa (❌), ittifak rengi yanlışsa (🎨) ya da iki robotun kayıt toplamı resmi skordan çok farklıysa (⚖️) uyarır.'],
    ],
  },
  {
    id: 'strateji', t: '🧠 Strateji (Master)', body: [
      ['⏰ Sıradaki maçımız', 'Brifing’in üstünde: program yüklüyse bizim sıradaki maçımız, kaç dakika kaldığı, rengimiz, partner ve rakipler. Dokununca brifing o maça açılır; ↻ Program ile güncellenir. Brifingde her robotun FTCScout sırası/OPR’ı ve OPR’a göre tahmini skor da görünür (scouting verisi olmasa bile).'],
      ['📣 Brifing', 'Sıradaki maç için sürücülere tam ekran özet: rakip tehlikesi, otonom başlangıçları, aksiyon maddeleri.'],
      ['🎨 Görünüm', '⚙ Ayarlar → 🎨 Görünüm: vurgu rengi (hazır renkler ya da + ile istediğiniz renk), yazı boyutu, köşe yuvarlaklığı, sıkı/ferah yerleşim, animasyonları azaltma, alt menü yazıları, kullanmadığınız sekmeleri gizleme ve uygulama açılınca gelen sekme. Ayrıca 🖌 Tüm renkler ile arka plan, kart, yazı, ittifak renkleri dahil her rengi, yazı tipini ve menüdeki her sekmenin adını, ikonunu ve sırasını değiştirebilirsiniz. Ayarlar yalnızca o cihazda geçerlidir; ↺ ile varsayılana dönülür.'],
      ['✏️ Ekranları düzenle', '⚙ Ayarlar → 🎨 Görünüm → ✏️ Ekranları düzenle: Detaylı scout, maç ekranı, pit formu, takım kartı, strateji ve sync ekranlarında her bölümün/alanın üstünde ↑ ↓ (taşı), ✏️ (adı, ikonu ve seçenek yazıları) ve 🙈 (gizle) çıkar. Sekmeler arasında gezinip hepsini düzenleyin, sonra “Bitti”ye basın. Takım/maç numarası gibi zorunlu alanlar gizlenemez. 📤 Görünümü paylaş ile tüm düzeni bir koda çevirip ekip arkadaşlarınıza aynısını yükletebilirsiniz.'],
      ['🌐 Dil', 'Uygulama 100’den fazla dilde kullanılabilir: giriş ekranının sağ üstündeki 🌐 menüsünden ya da ⚙ Ayarlar → 🌐 Dil’den seçin. Çeviriler makine çevirisidir; Türkçe asıl dildir. Bir dili ilk seçtiğinizde internet gerekir, sonra çevrimdışı da çalışır. Yalnızca uygulamanın kendi yazıları çevrilir – notlarınız, takım adları gibi verileriniz değişmez ve hiçbir yere gönderilmez. Arapça, Farsça, İbranice, Urduca gibi dillerde ekran sağdan sola döner.'],
      ['👆 Her şeyi değiştir', 'Düzenleme modunda alttaki panelde 👆 Seç’e basın, sonra ekrandaki herhangi bir yazıya, düğmeye, karta ya da menüye dokunun: yazısını değiştirin (o yazı uygulamanın her yerinde değişir), 🙈 ile gizleyin, yazı rengini, arka planını ve boyutunu ayarlayın. Sekmeler arasında gezinmek için 👆’yi kapatın. Yaptıklarınızın listesi ve tek tek geri alma: ⚙ Ayarlar → 🎨 Görünüm → 👆 Seçerek yapılan değişiklikler.'],
      ['🔔 Canlı takip', 'Sıradaki maç kartındaki 🔔 düğmesi. Açıkken (varsayılan) internet varsa FTCScout 2 dakikada bir yenilenir: maçımızın resmi sonucu gelince (“Q12 bitti: Kazandık 🎉”), sıralamamız değişince ve maçımıza 10 dk kala ekranın altında bildirim çıkar; izin verilirse telefon bildirimi de gelir. Kapatınca yenileme durur.'],
      ['🖨 Rakip raporu', 'Brifing başlığındaki 🖨: sıradaki maç için tek sayfalık rapor (önce rakipler, sonra partner ve biz). Her takım için resmi sıra/G-M-B/OPR, scouting ortalamaları, güçlü/zayıf evre, otonom, yapabildikleri ve stratejimiz. “Yazdır / PDF” ile kâğıda basın ya da PDF olarak kaydedip paylaşın.'],
      ['📋 Picklist', 'Ağırlıklı/Net Katkı’ya göre sıralama, sürükle-bırak; Seçildi/Elendi işaretleme.'],
      ['📡 FTCScout ile ittifak seçimi', 'Picklist ve İttifak ekranının üstündeki “FTCScout verisi” kutusundan etkinlik seçin (Turnuva Programı’nda seçtiğiniz etkinlik otomatik gelir). Her takımın yanında resmi sıra, galibiyet-mağlubiyet-beraberlik ve OPR (maç başına tahmini puan katkısı; oto/TeleOp ayrı) görünür. Etkinlikteki scout edilmemiş takımlar da listeye girer. Picklist’te “📡 OPR” / “📡 Sıralama” ile sıralayabilir, İttifak’ta OPR’ı partner önerisine %30 ağırlıkla katabilirsiniz.'],
      ['🤝 İttifak', 'Karşılaştırma, kafa kafaya, partner önerisi ve 🧬 Sinerji/What-If (3 robotluk eleme ittifakı).'],
      ['🎲 Simül. & 📄 Rapor', '2’ye 2 maç tahmini, FTCScout programı (etkinlik kodunu girin ya da “Türkiye”, “İstanbul”, “Hisar” gibi arayın; program yayınlanmadıysa kayıtlı takımlar görünür, sayfa açıkken 2 dk’da bir kendiliğinden yenilenir), 🧮 Puan Modeli (kural kitabına göre ayarlayın). Rapor: 🖨 Yazdır/PDF ve 🎤 Jüri Sunum Modu.'],
      ['🎯 Seçim', 'İttifak seçimi simülatörü: kaptanlar FTCScout sıralamasından, her kaptan kalan en değerli takımı seçer (değer: 📡 OPR, 📝 scouting ya da karma). Seçim sırasında gerçekte kim seçildiyse dokunun; tahminler, bizim nerede olacağımız ve sıramız gelince önerilen takım anında güncellenir. ↶ Geri al / Sıfırla. İttifak sayısı ve ittifak başına takım ayarlanabilir; girişler cihazda saklanır.'],
      ['🏆 Playoff tahmini', 'Strateji → 🎯 Seçim’in altında: ittifaklar seçildiyse gerçek playoff eşleşmeleri ve bitmiş maç sonuçları FTCScout’tan, yoksa seçim simülatörünün tahmini kullanılır. Çift eleme ağacı 3000 kez oynatılır; her ittifakın finale çıkma ve şampiyonluk ihtimali ile maç maç kim kazanır görünür. Final 3 maçta 2 galibiyet seçilebilir.'],
      ['🎬 Hareketli simülatör', 'Simül. sekmesinin başında: programdan maç seçin (bizim sıradaki maç ★ otomatik gelir) ya da 4 takımı yazın, ▶ ile maçı saha üzerinde izleyin (1×–16× hız). Robotların beklenen puanı FTCScout OPR’ından, yoksa scouting’den gelir; her oynatma farklıdır. 🎲 1000 kez simüle et kazanma ihtimalini verir.'],
      ['📈 Final sıralama tahmini', 'Simül. sekmesinin sonunda: kalan eleme maçları 2000 kez oynatılır (RP: galibiyet 3, beraberlik 1 + bonus RP; eşitlikte ortalama puan). Her takımın tahmini final sırası, aralığı ve kaptan olma (ilk N) ihtimali; bizim takım ayrıca vurgulanır.'],
    ],
  },
  {
    id: 'ekip', t: '🛠 Ekip', body: [
      ['🎨 Taktik tahtası', 'Ekip → 🎨 Tahta: saha resmi üstüne ✏️ kalem ya da ➜ ok ile rota çizin, 🤖 Taşı ile K1/K2/M1/M2 robot simgelerini yerleştirin, 🧽 ile çizgi silin. Başlık, maç ve plan notu yazıp “Kaydet ve paylaş”a basın: tüm ekip görür. Kayıtlı tahtalar listesinden açıp güncelleyebilirsiniz.'],
      ['🔋 Batarya', 'Ekip → 🔋 Batarya: bataryaları ekleyin (B1, B2…). Durum akışı: 🔋 Dolu → 🤖 Maçta kullanıldı → 🔌 Şarja takıldı → ⚡ Şarj oldu. Uygulama sıradaki maç için en uzun süredir dolu bekleyen bataryayı önerir; voltaj 12,8 V altındaysa uyarır. Her bataryanın maç sayısı ve geçmişi tutulur.'],
      ['🔧 Arıza günlüğü', 'Ekip → 🔧 Arıza: robotta bulunan sorunu parça (şasi, intake, kol…), önem (hafif/orta/ciddi) ve görüldüğü maçla kaydedin. “🔧 Üstleniyorum” ile tamire başlayan, “✅ Çözüldü” ile kapatan görünür. Açık ciddi arıza sayısı alt menüdeki 🛠 Ekip sekmesinde kırmızı rozetle gösterilir; en çok sorun çıkaran parçalar listenin üstünde yazar.'],
      ['📅 Gün planı', 'Ekip → 📅 Plan: teknik kontrol, jüri mülakatı, tören, yemek gibi takım programını saat ve yerle ekleyin. FTCScout’ta program yüklüyse (Strateji → 🎲 Simül. ya da 📺 Yayın) bizim maçlarımız da zaman çizelgesine kendiliğinden girer. “Sıradaki” en üstte; her maddeden 10 dakika önce ekipteki herkese hatırlatma çıkar. Maçımıza 1 saatten az kalınca her ekranın üstünde ⏰ geri sayım görünür (partner ve rakiplerle).'],
      ['📦 Yedek parça', 'Ekip → 📦 Parça: turnuvaya götürdüğünüz parçaları adet, en az adet ve yeriyle ekleyin. “➖ Aldım / ➕ Koydum” ile adet değişir, kimin aldığı yazılır; en az adede inen parça kırmızıya döner ve listenin başına geçer.'],
      ['📣 Duyuru', 'Ekip → 📣 Duyuru: ekibe kısa duyuru yazın (örn. “Q14 için 10:30’da kuyrukta olun”). Duyuru herkesin ekranının üstünde “Okudum” diyene kadar görünür; 🚨 Acil olanlar kırmızıdır. 📌 Sabitle ile süresiz kalır, yoksa seçtiğiniz süre (1 saat–3 gün) sonunda kalkar.'],
      ['🎤 Jüri provası', 'Ekip → 🎤 Jüri: mühendislik süreci, robot tasarımı, yazılım, takım ve topluluk, strateji ve portfolyo konularında hazır mülakat soruları. 🎲 Rastgele soru ile prova yapın, zamanlayıcıyı (1–15 dk) başlatın, her sorunun ekip cevabını not olarak kaydedin; kaç sorunun hazır olduğu üstte görünür.'],
      ['📒 Maç sonrası değerlendirme', 'Ekip → 📒 Değerl.: kendi maçımızdan sonra sonuç, skorlar, otonomun çalışıp çalışmadığı, aldığımız ceza, sürüş hissi ve “iyi giden / düzeltilecek” notları. Üstte galibiyet-mağlubiyet, ortalama ve en yüksek skor, otonom başarı yüzdesi, maç başı ceza ve skor grafiği çıkar.'],
      ['✅ Kontrol listesi', 'Ekip → ✅ Liste: hazır şablonlar (maç öncesi, maç sonrası, turnuva çantası) ya da boş liste. Maddeleri işaretleyen kişi ve zaman görünür; her maçtan önce ↺ Sıfırla. İki kişi aynı anda işaretlerse son kaydeden geçerli olur.'],
    ],
  },
  {
    id: 'gorevler', t: '✅ Görevler', body: [
      ['Mentör', 'Görevler → Mentör → ➕ Görev Ata: 🎯 maç izleme (aralık + istasyon ya da Tüm robotlar), 🔧 pit, 🧠 özel. 📊 Takip’te canlı ilerleme; 4+ ardışık maçta yorgunluk uyarısı.'],
      ['Birden çok kişiye görev', 'Kime bölümünde birden çok kişiye dokunun (ya da “Herkesi seç”). Her kişiye görevin kendi kopyası gider; herkes kendi ilerlemesini tamamlar, kartta “👥 N kişiye verildi” yazar. Maç izlemede “Robotları kişilere dağıt” ile her kişiye sırayla farklı robot (Kırmızı 1, Kırmızı 2, Mavi 1, Mavi 2) verilir; kapalıysa herkes aynı robotu izler (çift gözlem için). 👥 Ortak havuz tek başına seçilir.'],
      ['Üye', '📋 Görevlerim: Bekleyen/Devam/Tamamlanan. Kayıt girince görev kendiliğinden ilerler. 🔁 Devret veya havuzdan ✋ Üstlen.'],
      ['Rozetler', 'Keskin Göz, Pit Uzmanı, 5’te 5 Seri, Maratoncu, İlk Görev.'],
    ],
  },
  {
    id: 'ortakoda', t: '🤝 Ortak oda', body: [
      ['Oluştur / katıl', '⇄ Alan → 🤝 Ortak Oda Oluştur (ROOM- kodu) veya 🔑 Kodla Katıl.'],
      ['Aktar', 'Takım alanında Sync → 🤝 Ortak Odaya Aktar: maç, pit, fotoğraf, picklist arasından seçin.'],
      ['Gizlilik', 'Görevler ve picklist takımda kalır; yalnızca seçtiğiniz veri odaya gider. Başka takımın kaydı düzenlenemez.'],
    ],
  },
  {
    id: 'ayarlar', t: '⚙ Ayarlar', body: [
      ['Tema', '🌑 OLED (varsayılan), 🌙 Koyu, ⚡ Saha (parlak salon), ☀️ Açık.'],
      ['Tek el / uyanık', 'Sağ/sol el düzeni; maç ekranında ekranı uyanık tutma.'],
      ['Ceza puanları', 'Minor/Major puanı Net Katkı hesabında kullanılır; kural kitabına göre ayarlayın.'],
    ],
  },
  {
    id: 'turnuva', t: '📋 Turnuva günü', body: [
      ['Önce', 'Herkes kayıtlı ve takımda, program yüklü, puan modeli ve görevler ayarlı, bir cihaz Master, şarjlar dolu.'],
      ['Sırasında', '⚡ Maç ekranı açık; Bitir → QR → Master; pit turları; garaj durumu güncel; maçtan önce 📣 Brifing.'],
      ['Sonra', '🧪 Uyuşmazlıkları çöz, 📋 Picklist’i sırala, 🤝 Sinerji, 📄 Rapor, JSON/CSV yedek.'],
    ],
  },
  {
    id: 'sorun', t: '🛟 Sorun giderme', body: [
      ['Nokta uzun süre kırmızı', 'İnternet yoksa normal; kayıtlar cihazda. QR/metin koduyla Master’a aktarın.'],
      ['“Kod geçersiz”', 'Tireler dahil tam kodu girin; büyük/küçük harf fark etmez.'],
      ['Kamera açılmıyor', 'Tarayıcıda kamera iznini verin; adres https ile açılmalı.'],
      ['QR okunmuyor', 'Ekran parlaklığını artırın; olmazsa 📋 Hızlı Metin Kodu.'],
      ['Takımlar/Strateji yok', 'Cihaz Scouter rolünde; başlıktan 🧠 Master yapın.'],
      ['Şifremi unuttum', 'Mentörünüze başvurun.'],
    ],
  },
];

export default function Guide({ onClose }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState({});
  const v = q.trim().toLocaleLowerCase('tr');
  const shown = useMemo(
    () => SECTIONS.map((s) => ({ ...s, body: v ? s.body.filter(([h, b]) => (h + ' ' + b + ' ' + s.t).toLocaleLowerCase('tr').includes(v)) : s.body })).filter((s) => !v || s.body.length),
    [v],
  );

  return (
    <div className="mx-auto grid max-w-2xl gap-3 px-3 py-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">📖 Kullanım Kılavuzu</h1>
          <p className="text-sm text-muted">Biobuzz Scout · scout.serli.net</p>
        </div>
        <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={onClose}>Kapat</button>
      </div>
      <a className="btn-primary min-h-[52px] w-full" href="./kilavuz.html" target="_blank" rel="noopener">🎞 Sunum kılavuzunu aç (slayt slayt, her dilde)</a>
      <input className="input" placeholder="Ara (ör. QR, picklist, pit)" value={q} onChange={(e) => setQ(e.target.value)} />
      {!v && (
        <div className="flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#g-${s.id}`} className="rounded-full border border-line bg-raised px-3 py-1 text-xs font-semibold">{s.t}</a>
          ))}
        </div>
      )}
      {shown.map((s) => {
        const isOpen = v ? true : open[s.id] ?? true;
        return (
          <section key={s.id} id={`g-${s.id}`} className="card grid gap-2 scroll-mt-3">
            <button className="flex items-center justify-between text-left" onClick={() => setOpen((o) => ({ ...o, [s.id]: !(o[s.id] ?? true) }))}>
              <h2 className="text-lg font-extrabold">{s.t}</h2>
              <span className="text-muted">{isOpen ? '▾' : '▸'}</span>
            </button>
            {isOpen && (
              <div className="grid gap-3">
                {s.body.map(([h, b], i) => (
                  <div key={i} className="grid gap-0.5">
                    <div className="font-bold">{h}</div>
                    <p className="text-sm text-muted">{b}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {v && !shown.length && <p className="text-sm text-muted">Sonuç bulunamadı.</p>}
      <p className="pt-2 text-center text-xs text-muted">Daha fazlası için mentörünüze danışın · Qubitrobotics #37677</p>
    </div>
  );
}
