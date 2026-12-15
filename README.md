# كلهم / Kolahm

مساعد شخصي بيتكلم مصري. بيشتغل على الكمبيوتر (ويندوز) وعلى الموبايل، وبيتعلم من المستخدم نفسه: اسمه، شغله، وملفاته. مفيش أي حاجة عن أي مستخدم متخزنة في الكود.

- **منصور** — تطبيق ويندوز: بيقرا ملفات إكسل وCSV من الفولدرات اللي تختارها، بيسجّل صفوف جديدة في المكان الصح، بيعمل نسخة احتياطية قبل أي كتابة ويتحقق بعدها، بيقرا واتساب ويجهّز مسودة رد (مفيش إرسال من غير موافقة على مسودة بعينها)، وبينفّذ مهام بوقت.
- **كلهم** — تطبيق الموبايل (صفحة بتتضاف على الشاشة الرئيسية): زر كبير للكلام وزر كاميرا، والرد بيتقرا بصوت عالي. الكلام بيتحوّل لنص على التليفون نفسه، والفهم والردود على موديل مستضاف، وأي حاجة بتتكتب بتستنى تأكيد. المستخدم بيختار اسم المساعد وصورته.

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
| رد مسموع بالمصري (صوت التليفون) | مبني، بيستخدم أول صوت عربي موجود على الجهاز. **مش متجرّب على تليفون، وجودة الصوت بتختلف من جهاز لجهاز** |
| الكاميرا: تصور حاجة والموديل يبص عليها | مبني ومتجرّب في المتصفح برد موديل محاكى (الصورة بتوصل للمزوّد). **مش متجرّب على جوجل بمفتاح حقيقي** |
| اسم المساعد وصورته (من صور التليفون) | مبني ومتجرّب في المتصفح: بتفضل محفوظة بعد إعادة التحميل. **منتقي صور التليفون الحقيقي مش متجرّب** |
| الكتابة في ملف على الموبايل | التطبيق بيسجل في سجله المحلي ويستنى تأكيد. **مش بيكتب في ملف إكسل على التليفون** |

أي حاجة مكتوب عليها ويندوز-بس (المثبّت، الاختصارات، واتساب ويب) **مش متجرّبة على ويندوز حقيقي**.

---

## تطبيق الموبايل

الشاشة كلها زرين: زر كبير للكلام وزر للكاميرا. الرد بيتقرا بصوت عالي، فمفيش حاجة مهمة محتاجة قراية ولا كتابة.

1. افتح https://mohamedmansour1998.github.io/jaw/app/ من كروم على أندرويد.
2. من القائمة اختار «إضافة إلى الشاشة الرئيسية».
3. اضغط الصورة في أعلى الشاشة واختار اسم المساعد وصورته من صور التليفون، والصق مفتاح Gemini المجاني من https://aistudio.google.com/apikey (بيتخزن على تليفونك بس، ومش بيتبعت لأي حد غير جوجل).
4. اضغط الزر الكبير واتكلم، أو زر الكاميرا وصوّر أي حاجة والموديل هيبصلك عليها.
5. لو محتاج تكتب بالإيدي، فيه زر كلام مكتوب جنب الميكروفون. مفيش حاجة مهمة محتاجاه برّاه.

أول تشغيل بينزّل نموذج الكلام (حوالي 69 ميجا) من مستودع صاحبه على Hugging Face، وبيتحفظ بعد كده.

**المزوّدين والمفاتيح:** التطبيق مبني على واجهة واحدة، ومفيش مزوّد محتكر. من الإعدادات تختار المزوّد والموديل وتحط مفتاحك بنفسك، والمفتاح بيتخزن على تليفونك بس:

| المزوّد | المفتاح من | ملاحظة |
| --- | --- | --- |
| Kado (الافتراضي) | https://kado.so/sign-up | مجاني بدون كارت، بحث مدمج في كل طلب، ومتموّل بإعلانات موضوعية |
| Gemini | https://aistudio.google.com/apikey | طبقة مجانية بدون كارت، وبتدعم الصور والبحث في المجاني |
| Groq | https://console.groq.com/keys | مجاني، سريع، حدود يومية |
| OpenRouter | https://openrouter.ai/keys | موديلات مجانية بحدود |
| Anthropic | https://console.anthropic.com/settings/keys | مفيش طبقة مجانية، بالدفع |
| أي خدمة متوافقة مع OpenAI | من الخدمة نفسها | اختار «أي خدمة متوافقة» واكتب عنوان الخدمة والموديل |

عشان تضيف مزوّد جديد في الكود: اكتب دالة `build` جديدة في `phone/app/llm.mjs` بترجع `{ url, headers, body, parse }`، وضيفها للجدول `PROVIDERS`. بس كده: كل باقي التطبيق مش بيتغير، والاحتياطي المحلي لسه شغال لو المزوّد وقع.

**أول دقيقة:** الصفحة بتفتح على الشات علطول، مفيش تسجيل ولا حاجة قبل أول فايدة. اضغط الزر الكبير وقول «سجل مصروف 200»: هيفهمك ويعرض عليك السجل ويستنى تأكيدك، وبعدها بيظهر زر مشاركة للملخص. ده كله من غير مفتاح ومن غير أي حساب. المفتاح بيتطلب بس لما تعوز ردود أذكى وبحث وكاميرا.

**الصور:** صورة الكاميرا بتتصغّر على التليفون قبل ما تتبعت، وبتروح للمزوّد بس. الموديل بيقراها ويجاوب بس، ومبيكتبش حاجة من نفسه: أي تسجيل بيتعرض عليك وبيستنى تأكيدك. من غير مفتاح، زر الكاميرا مبيشتغلش، والتطبيق بيقولك كده.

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

الكود مصدره متاح لصاحبه بس، وكل الحقوق محفوظة. ملف `LICENSE` بيقول بالنص إنه مفيش أي حق لأي حد تاني: لا نسخ ولا تعديل ولا نشر ولا إعادة استخدام.
نموذج الكلام مش منشور هنا؛ بيتحمّل من مستودع صاحبه على Hugging Face.

---

## English

Kolahm (كلهم) is a personal assistant that speaks Egyptian Arabic, for Windows and Android. It starts blank for every user and learns that person: their name, their work, their files. Nothing about any user is baked into the code or the defaults.

- **Mansour** is the Windows app: it reads spreadsheets from folders you allow, appends rows to the right sheet and column with a backup and a post-write verification, reads WhatsApp and drafts replies (it never sends without an explicit approval of that exact draft), and runs timed tasks (a task missed while the machine was off is logged as missed, never run late).
- **Jaw** is the phone app: a page you add to your home screen. The screen is two buttons, one large talk button and a camera button, and replies are read aloud, so nothing important depends on reading or typing. Arabic speech is transcribed on the device, understanding and replies come from a hosted model you choose (the camera sends a photo for the model to look at), and anything that gets written waits for your confirmation. You pick the assistant's name and its picture from your phone's photos. It opens straight into the chat with no sign-up: press the big button, say what you want, confirm the record it shows back, and a share button appears so you can show someone what it did.

Phone app: https://mohamedmansour1998.github.io/jaw/app/

Providers are one interface in `phone/app/llm.mjs`. Kado is the default (free, no card, web search built into every request); Gemini, Groq, OpenRouter, Anthropic and any OpenAI-compatible service with your own base URL are one click away. You paste your own key in Settings and it stays on the device. To add a provider in code, write a `build` function that returns `{ url, headers, body, parse }` and add it to `PROVIDERS`. The local on-device fallback keeps working when a provider fails or there is no key.

Nothing Windows-specific has been run on Windows, and the phone app has not been run on a real phone. The camera path has been tested in a browser against a stubbed model reply, not against Google with a real key. Spoken replies use whatever Arabic voice the device has, so how they sound varies by phone. The table above says exactly what was tested and what was not.
