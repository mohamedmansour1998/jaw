# جو / Jaw

مساعد شخصي بيتكلم مصري. بيشتغل على الكمبيوتر (ويندوز) وعلى الموبايل، وبيتعلم من المستخدم نفسه: اسمه، شغله، وملفاته. مفيش أي حاجة عن أي مستخدم متخزنة في الكود.

- **منصور** — تطبيق ويندوز: بيقرا ملفات إكسل وCSV من الفولدرات اللي تختارها، بيسجّل صفوف جديدة في المكان الصح، بيعمل نسخة احتياطية قبل أي كتابة ويتحقق بعدها، بيقرا واتساب ويجهّز مسودة رد (مفيش إرسال من غير موافقة على مسودة بعينها)، وبينفّذ مهام بوقت.
- **جو** — تطبيق الموبايل (صفحة بتتضاف على الشاشة الرئيسية): الكلام بيتحوّل لنص على التليفون نفسه، والفهم والردود على موديل مستضاف، وأي حاجة بتتكتب في ملف بتستنى تأكيد.

رابط تطبيق الموبايل: https://mohamedmansour1998.github.io/jaw/app/

---

## الحالة بصراحة / Honest status

| الحاجة | الحالة |
| --- | --- |
| تسجيل صف جديد في إكسل/CSV مع نسخة احتياطية وتحقق بعد الكتابة | مبني ومُختبر |
| ملخص «صورة الدورة» بعد كل تسجيل وبيان اللي اتغيّر | مبني ومُختبر |
| قراءة واتساب وتجهيز مسودة رد | مبني، مُختبر على صفحة محاكية فقط، **مش متجرّب على واتساب حقيقي** |
| المهام بوقت (المهمة اللي تفوت بتتسجل «فاتت» مش تتنفذ متأخر) | مبني ومُختبر |
| مثبّت ويندوز (بدون أدمن، ملف log، تراجع عند الفشل) | مبني، مُختبر على محاكاة، **مش متجرّب على ويندوز حقيقي** |
| تحويل الكلام العربي على الجهاز (Nawah-ASR-60M) | مُختبر في Node وفي كروم حقيقي: مقطع 4.25 ثانية اتفرّغ في 1.2 ثانية. **مش متجرّب على تليفون ولا على صوت مستخدم** |
| طبقة الذكاء: مزوّد قابل للتبديل + احتياطي محلي | مبني ومُختبر باختبارات. **مش متجرّب على مزوّد حقيقي من غير مفتاح** |
| أسئلة محتاجة معلومات حديثة (بحث + مصادر) | مبني، بيرجّع المصادر مع الإجابة. **مش متجرّب على مزوّد حقيقي** |
| قراءة ملف إكسل من الموبايل | مُختبر في المتصفح على ملف حقيقي |
| الكتابة في ملف على الموبايل | التطبيق بيسجل في سجله المحلي ويستنى تأكيد. **مش بيكتب في ملف إكسل على التليفون** |

أي حاجة مكتوب عليها ويندوز-بس (المثبّت، الاختصارات، واتساب ويب) **مش متجرّبة على ويندوز حقيقي**.

---

## تطبيق الموبايل

1. افتح https://mohamedmansour1998.github.io/jaw/app/ من كروم على أندرويد.
2. من القائمة اختار «إضافة إلى الشاشة الرئيسية».
3. افتح الإعدادات والصق مفتاح Gemini المجاني من https://aistudio.google.com/apikey (بيتخزن على تليفونك بس، ومش بيتبعت لأي حد غير جوجل).
4. اضغط الميكروفون واتكلم.

أول تشغيل بينزّل نموذج الكلام (حوالي 69 ميجا) من مستودع صاحبه على Hugging Face، وبيتحفظ بعد كده.

**الخصوصية بصراحة:** الصوت بيتحوّل لنص على التليفون، والصوت نفسه مش بيتبعت لأي مكان. لكن النص بيروح للمزوّد اللي تختاره عشان يفهم الطلب. في الطبقة المجانية من جوجل، جوجل بتستخدم المحتوى لتحسين منتجاتها (ده مكتوب في صفحة أسعارهم). لو ده مش مناسب، غيّر المزوّد من الإعدادات، أو استخدم التطبيق من غير مفتاح: هيفهم بالمحلي ويسجّل، بس من غير ردود كلامية ولا بحث.

---

## منصور على ويندوز

1. نزّل الكود (Code → Download ZIP) وفك الضغط في فولدر عادي.
2. اضغط `install.bat` مرتين. مش محتاج أدمن.
3. كل خطوة بتتكتب في `install.log`، ولو حصل فشل بيقولك الخطوة والسبب وبيشيل اللي عمله.
4. أول ما يفتح: اختار الفولدرات اللي هو يشتغل فيها. مش بيقرا ولا بيكتب برّه الفولدرات دي.

## التطوير

```bash
npm install
node server.mjs          # الواجهة على http://127.0.0.1:8765
node test/analyst.test.mjs && node test/logger.test.mjs && node test/chat.test.mjs \
  && node test/cycle.test.mjs && node test/infer.test.mjs && node test/whatsapp.test.mjs \
  && node test/llm.test.mjs
```

اختبار الكلام (`test/stt.test.mjs`) محتاج ملفات النموذج محليًا (`NAWAH_DIR`)، وبيتخطى من غيرها.

## بنية المستودع

```
install.bat install.ps1   مثبّت ويندوز
server.mjs chat.mjs       الواجهة المحلية وفهم الأوامر
logger.mjs analyst.mjs    الكتابة في الملفات وتحليلها
cycle.mjs                 ملخص الدورة والفرق بعد كل تسجيل
whatsapp.mjs              قراءة واتساب وتجهيز المسودات
scheduler.mjs             المهام بوقت
lib/sheet/                قارئ إكسل وCSV وحساب المعادلات (JS خالص، بيشتغل في المتصفح كمان)
phone/app/                تطبيق الموبايل: صفحة + كلام على الجهاز + طبقة الذكاء
```

## الترخيص

الكود لسه من غير ترخيص: كل الحقوق محفوظة لحد ما صاحب المشروع يختار ترخيص.
نموذج الكلام مش منشور هنا؛ بيتحمّل من مستودع صاحبه على Hugging Face.

---

## English

Jaw (جو) is a personal assistant that speaks Egyptian Arabic, for Windows and Android. It starts blank for every user and learns that person: their name, their work, their files. Nothing about any user is baked into the code or the defaults.

- **Mansour** is the Windows app: it reads spreadsheets from folders you allow, appends rows to the right sheet and column with a backup and a post-write verification, reads WhatsApp and drafts replies (it never sends without an explicit approval of that exact draft), and runs timed tasks (a task missed while the machine was off is logged as missed, never run late).
- **Jaw** is the phone app: a page you add to your home screen. Arabic speech is transcribed on the device, understanding and replies come from a hosted model you choose, and anything that touches a file waits for your confirmation.

Phone app: https://mohamedmansour1998.github.io/jaw/app/

Nothing Windows-specific has been run on Windows, and the phone app has not been run on a real phone. The table above says exactly what was tested and what was not.
