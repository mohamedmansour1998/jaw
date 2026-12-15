# كلهم — كود الـ Worker

الملف `worker.js` هو الكود الشغّال على Cloudflare Worker
(https://kolahm.mohamed18mansour1998.workers.dev/).

- المسارات: `POST /` للمحادثة والبحث (`{"messages":[...]}` أو `{"search":true,...}`)،
  و`POST /image` للصور (`{"prompt":"...","steps":4}`) على Workers AI.
- الأسرار على Cloudflare باسمها بس (GEMINI_API_KEY, GROQ_API_KEY, TAVILY_API_KEY)،
  مش في الملف ده ومش في الريبو.
- النشر: من لوحة Cloudflare (Workers & Pages → kolahm → Edit code) أو من الـ API.
