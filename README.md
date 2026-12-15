# جو / منصور

مساعد مصري شغال على جهازك، من غير سحابة ومن غير اشتراك. المشروع فيه منتجين:

- **منصور** — تطبيق ويندوز: بيقرا ملفات الدورة بتاعتك (إكسل وCSV)، بيسجّل أرقام في الصف الصح، بيعمل صورة دورة بعد كل تسجيل، بيقرا واتساب ويجهّز مسودة رد، وبينفّذ مهام بوقت.
- **جو** — تطبيق الموبايل (أندرويد). لسه تحت الإنشاء. الهدف إنه يشتغل لوحده على التليفون، بدون إنترنت وبدون كمبيوتر، والكلام يتفهم على الجهاز نفسه.

---

## الحالة بصراحة / Honest status

| الحاجة | الحالة |
| --- | --- |
| تسجيل الأرقام في إكسل/CSV مع نسخة احتياطية وتحقق بعد الكتابة | مبني ومُختبر |
| صورة الدورة بعد كل تسجيل، وبيان اللي اتغيّر | مبني ومُختبر |
| قراءة واتساب وتجهيز مسودة رد (بدون إرسال إلا بموافقة على مسودة بعينها) | مبني، مُختبر على صفحة محاكية فقط، **مش متجرّب على واتساب حقيقي** |
| المهام بوقت، والتسجيل «فاتت» بدل التنفيذ المتأخر | مبني ومُختبر |
| مثبّت ويندوز (بدون أدمن، ملف log، تراجع عند الفشل) | مبني، مُختبر على محاكاة، **مش متجرّب على ويندوز حقيقي** |
| تطبيق الموبايل جو | **لسه مش مبني**. الموجود: وحدة تحويل الكلام لنص (stt-nawah.js) |
| تحويل الكلام العربي محليًا (وحدة Nawah) | مبني ومُختبر في Node وفي كروم حقيقي (onnxruntime-web، WASM، خيط واحد): مقطع 4.25 ثانية اتفرّغ في 1.2 ثانية والنص مطابق للتنفيذ المرجعي. **لسه متجرّبش على صوت المستخدم ولا على تليفون** |

كل حاجة مكتوب عليها «مُختبر» اتجرّبت باختبارات في المستودع ده على ملفات صناعية. أي حاجة ويندوز-بس (المثبّت، الاختصارات، فتح كروم، واتساب ويب) **مش متجرّبة على ويندوز**.

---

## إيه اللي بيشتغل إزاي

### منصور (ويندوز)

```
install.bat          بيدوّر على PowerShell، بيشيل علامة «ملف من الإنترنت»، وبيشغّل install.ps1
install.ps1          بيثبّت في %LOCALAPPDATA%\Mansour، وبيعمل اختصار، ويسجّل الدخول لواتساب مرة واحدة
server.mjs           الواجهة المحلية على 127.0.0.1:8765 (شاشة الفولدرات + المحادثة + صورة الدورة)
chat.mjs             فهم الأوامر: تسجيل، مهام، واتساب، أسئلة عن الدورة
logger.mjs           يختار الملف والعمود الصح، ويعمل نسخة احتياطية، ويكتب صف واحد بس
analyst.mjs          تحليل ملفات الدورة: مدخل، نافق، أوزان، CV%، FCR، تكلفة الكيلو
cycle.mjs            صورة الدورة، والفرق بين صورة وصورة
whatsapp.mjs         قراءة المحادثات وتجهيز مسودة رد (الإرسال بموافقة صريحة على رقم المسودة)
scheduler.mjs        مهام بوقت، ولو الجهاز كان مقفول بتتسجّل «فاتت»
lib/sheet/           قارئ إكسل وCSV وحساب معادلات، مكتوب من الأول بدون مكتبات خارجية
```

قواعد ثابتة في التصميم:
- مفيش رقم بيتخترع. أي رقم في التقرير بيرجّع لخلية في ملفك.
- مفيش خلية موجودة بتتغيّر. الإضافة صف جديد بس.
- قبل أي كتابة: نسخة احتياطية، وبعدها تحقق إن الصفوف القديمة زي ما هي.
- أي رسالة لحد: مسودة تستنى موافقتك، ومفيش إرسال من نفسها.

### جو (أندرويد) — تحت الإنشاء

الخطة: صفحة تتضاف على الشاشة الرئيسية (PWA)، من غير APK ومن غير متجر، والنموذج بيتحمّل مرة واحدة وبعدها بتشتغل بدون إنترنت.

- الكلام: نموذج **Nawah-ASR-60M-Max-Arabic** (62.7 مليون معامل، عربي فقط، 29.86% WER على ست مجموعات اختبار في Open Universal Arabic ASR Leaderboard). بيشتغل في المتصفح بـonnxruntime-web. الملفات حجمها حوالي 69 ميجا (int8).
- **النموذج مش موجود في المستودع ده** لأن صاحبه مش ناشر ترخيص ليه. التطبيق بينزّله من مستودع المؤلف على Hugging Face وقت أول تشغيل.
- الفهم والتسجيل: نفس منطق منصور، مكتوب بالعربي المصري، بيتنفّذ محليًا.
- لو جهاز معيّن مش قادر يشغّل النموذج، البديل هو whisper.cpp بـWebAssembly. اتجرّب هنا كمان على نفس المقطع وطلّع النص صح، بس دقته على العربية أقل (Whisper small عند 30.6% WER في ورقة Whisper مقابل 29.86% لـNawah، والنسخ الصغيرة أسوأ بكتير).

---

## التشغيل

### ويندوز
1. نزّل الـzip وفك الضغط في فولدر عادي.
2. اضغط `install.bat` مرتين. مش محتاج أدمن.
3. كل خطوة بتتكتب في `install.log`، ولو حصل فشل بيقولك الخطوة والسبب وبيشيل اللي عمله.

### التطوير
```bash
npm install          # puppeteer-core
node server.mjs      # الواجهة على http://127.0.0.1:8765
node test/analyst.test.mjs && node test/logger.test.mjs && node test/chat.test.mjs \
  && node test/cycle.test.mjs && node test/infer.test.mjs && node test/whatsapp.test.mjs
```

---

## الترخيص / Licence

- الكود في المستودع ده: **لسه من غير ترخيص**. كل الحقوق محفوظة لحد ما صاحب المشروع يختار ترخيص.
- النماذج والصوت: النموذج مش منشور هنا، وبيرجع لمستودع صاحبه على Hugging Face.
- مكتبة `puppeteer-core` بترخيص Apache-2.0 (بتتثبّت من npm).

## English

Jaw (جو) is an Egyptian-Arabic assistant. Mansour (منصور) is the Windows desktop app: it reads farm spreadsheets (xlsx and CSV), appends rows to the correct sheet and column with a backup and a post-write verification, renders a cycle picture after every logged entry, reads WhatsApp and drafts replies (never sends without an explicit approval of that exact draft), and runs timed tasks (a task missed while the machine was off is logged as missed, never run late).

Every number in a report points back to a cell in the user's own file. Nothing is invented.

The Android app (جو) is not built yet. The repository contains its first piece: `phone/stt-nawah.js`, a browser/Node module that runs the Arabic speech model Nawah-ASR-60M locally through onnxruntime-web. No audio leaves the device.

Nothing Windows-specific has been run on Windows: the installer, the shortcuts, Chrome automation and WhatsApp Web are written but untested on a real Windows machine. The test suite runs on synthetic fixtures only.
