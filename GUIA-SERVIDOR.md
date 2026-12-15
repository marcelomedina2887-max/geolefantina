# Geo · Guía para encender el servidor

Con el servidor, Geo:
- publica sola en Instagram y Facebook a la hora del calendario, las 24 horas;
- arma la semana con el piloto automático;
- responde a los clientes por WhatsApp y manda la promo semanal a quienes la aceptaron;
- tiene usuarios con correo y contraseña, y equipo compartido con código de invitación.

Sin servidor (si `config.js` queda vacío), la app sigue funcionando en **modo local**: todo en el dispositivo y con tu propia clave de IA.

Necesitás estas cuentas (todas tienen plan gratis para empezar, salvo la IA y los mensajes de WhatsApp, que se pagan por uso):
- **Supabase**: el servidor.
- **Anthropic**: la IA (console.anthropic.com).
- **Meta for Developers**: Instagram, Facebook y WhatsApp (developers.facebook.com).

---

## 1. Crear el proyecto en Supabase

1. Entrá a supabase.com, creá una cuenta y un proyecto nuevo (región: São Paulo). Guardá la contraseña de la base de datos.
2. En **Project Settings → API** copiá:
   - **Project URL** (ej.: `https://abcdefgh.supabase.co`)
   - la clave **anon public**
3. En **Authentication → URL Configuration**:
   - **Site URL**: `https://marcelomedina2887-max.github.io/geolefantina/`
   - en **Redirect URLs** agregá esa misma dirección.

## 2. Crear las tablas

En **SQL Editor**, pegá y ejecutá, en este orden, el contenido de:
1. `supabase/migrations/20261215000000_geo.sql`
2. `supabase/migrations/20261215000100_geo_cron.sql`
3. `supabase/migrations/20261215000200_geo_permisos.sql`

Después ejecutá esto, cambiando los dos valores:

```sql
select vault.create_secret('https://TU-PROYECTO.supabase.co', 'project_url');
select vault.create_secret('UNA-CLAVE-LARGA-INVENTADA-POR-VOS', 'cron_secret');
```

## 3. Subir las funciones

Con la herramienta de Supabase en una compu (`npm i -g supabase`):

```bash
supabase login
supabase link --project-ref TU-PROYECTO
supabase functions deploy --use-api
```

Y cargá los secretos (los mismos valores de antes donde corresponda):

```bash
supabase secrets set ANTHROPIC_API_KEY=sk-ant-... CRON_SECRET=LA-MISMA-CLAVE-DEL-PASO-2 META_APP_ID=... META_APP_SECRET=... WA_VERIFY_TOKEN=OTRA-CLAVE-INVENTADA
```

Para la **voz en off** de los reels y las **fotos profesionales con IA** sumá también tu clave de OpenAI (platform.openai.com → API keys):

```bash
supabase secrets set OPENAI_API_KEY=sk-...
```

Opcionales: `OPENAI_TTS_MODEL` (por defecto `gpt-4o-mini-tts`) y `OPENAI_IMAGE_MODEL` (por defecto `gpt-image-1`). Las fotos con `gpt-image-1` pueden pedir que verifiques tu organización en OpenAI.

## 4. Conectar la app con el servidor

En el repositorio, editá `config.js`:

```js
window.GEO_CONFIG = {
  supabaseUrl: "https://TU-PROYECTO.supabase.co",
  supabaseAnonKey: "LA-CLAVE-ANON"
};
```

Esa clave es pública por diseño: la seguridad la ponen las reglas de la base de datos.
Al abrir la app te va a pedir crear usuario y contraseña, y después crear tu negocio.

## 5. Conectar Instagram y Facebook

Requisito: Instagram **profesional** (empresa o creador) vinculado a la **página de Facebook**.

1. En developers.facebook.com creá una app de tipo **Empresa**. Copiá el **App ID** y el **App Secret** (son `META_APP_ID` y `META_APP_SECRET` del paso 3).
2. Agregale los productos **Facebook Login for Business** e **Instagram** (API con inicio de sesión de Facebook).
3. Abrí **Herramientas → Explorador de la API Graph**, elegí tu app, tocá **Generar token** y marcá estos permisos:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`.
4. Copiá el token, pegalo en la app en **Conexiones → Instagram y Facebook** y tocá **Conectar**. Si administrás varias páginas, elegí la de la pastelería.

Mientras la app de Meta esté en **modo desarrollo**, solo publica en cuentas de personas con rol en la app (vos). Para tu propio negocio alcanza; para que otros negocios conecten sus cuentas, Meta pide la revisión de la app.

## 6. Conectar WhatsApp Business

1. En la misma app de Meta agregá el producto **WhatsApp** y registrá el número de la pastelería (no puede estar usándose en la app común de WhatsApp al mismo tiempo).
2. Creá un **usuario del sistema** en business.facebook.com → Configuración → Usuarios del sistema, dale acceso a la cuenta de WhatsApp y generá un **token permanente** con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
3. En la app de Geo, **Conexiones → WhatsApp Business**: pegá el **Phone number ID** y el token, y tocá **Conectar**.
4. En Meta → WhatsApp → **Configuración → Webhook**:
   - **URL**: la que muestra la app debajo del botón (termina en `/functions/v1/whatsapp`)
   - **Token de verificación**: el `WA_VERIFY_TOKEN` del paso 3
   - suscribite al campo **messages**.
5. Para la promo semanal, creá en WhatsApp Manager una **plantilla de marketing** llamada `promo_semanal`, idioma Español (ARG):
   - Encabezado: **Imagen**
   - Cuerpo: `{{1}}`
   - Pie: `Respondé BAJA para no recibir más promos`

   Meta la revisa en minutos u horas. Las promos solo llegan a clientes que escribieron **ALTA** o que marcaste con su permiso.

## Qué hace Geo sola y qué no

| | Automático |
|---|---|
| Instagram: foto, carrusel, reel, historia | Sí |
| Facebook: foto, varias fotos, video | Sí |
| WhatsApp: responder consultas | Sí (si alguien pide una persona, Geo se pausa y te avisa en «Clientes») |
| WhatsApp: promo semanal | Sí, con plantilla aprobada y solo a quien la aceptó |
| TikTok | No: TikTok no lo permite a apps nuevas. Aparece en «Para publicar hoy». |
| Reels nuevos | Se arman en la app (pestaña Reels). Geo publica sola los que ya están en la biblioteca. |
