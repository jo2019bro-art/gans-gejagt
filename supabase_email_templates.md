# Supabase E-Mail-Templates für gans-gejagt.fun

Im Supabase Dashboard unter **Authentication → Email Templates** einfügen.

---

## 1. Confirm signup (Registrierung bestätigen)

**Subject (Betreff):**
```text
gans-gejagt.fun – E-Mail-Adresse bestätigen
```

**Body (HTML):**
```html
<div style="background:#F7F5F0;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0B3C26;">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #C0C0C0;border-radius:16px;overflow:hidden;">
    <div style="background:#0B3C26;padding:22px 24px;border-bottom:3px solid #D4AF37;">
      <div style="font-size:20px;font-weight:700;color:#F7F5F0;letter-spacing:-0.02em;">
        gans-gejagt<span style="color:#D4AF37;">.fun</span>
      </div>
      <div style="font-size:12px;color:#C0C0C0;margin-top:2px;">
        Gänse-Graffiti Jagd · Siegburg &amp; Hennef
      </div>
    </div>
    <div style="padding:26px 24px;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#0B3C26;">Willkommen bei gans-gejagt.fun!</h2>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#4B6156;">
        Bestätige kurz deine E-Mail-Adresse, um neue Gänse-Graffitis als Pionier zu melden, Check-ins zu sammeln und in der Rangliste aufzusteigen.
      </p>
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#D4AF37;color:#0B3C26;font-weight:700;font-size:14px;text-decoration:none;padding:12px 22px;border-radius:10px;border:1.5px solid #0B3C26;">
        E-Mail jetzt bestätigen
      </a>
      <p style="margin:22px 0 0;font-size:12px;color:#4B6156;">
        Falls du dich nicht bei <strong>gans-gejagt.fun</strong> registriert hast, kannst du diese E-Mail einfach ignorieren.
      </p>
    </div>
  </div>
</div>
```

---

## 2. Reset Password (Passwort zurücksetzen)

**Subject (Betreff):**
```text
gans-gejagt.fun – Passwort zurücksetzen
```

**Body (HTML):**
```html
<div style="background:#F7F5F0;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0B3C26;">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #C0C0C0;border-radius:16px;overflow:hidden;">
    <div style="background:#0B3C26;padding:22px 24px;border-bottom:3px solid #D4AF37;">
      <div style="font-size:20px;font-weight:700;color:#F7F5F0;letter-spacing:-0.02em;">
        gans-gejagt<span style="color:#D4AF37;">.fun</span>
      </div>
      <div style="font-size:12px;color:#C0C0C0;margin-top:2px;">
        Gänse-Graffiti Jagd · Siegburg &amp; Hennef
      </div>
    </div>
    <div style="padding:26px 24px;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#0B3C26;">Passwort zurücksetzen</h2>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#4B6156;">
        Du hast angefordert, dein Passwort für <strong>gans-gejagt.fun</strong> zurückzusetzen. Tippe auf den Button, um direkt in der App ein neues Passwort festzulegen:
      </p>
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#D4AF37;color:#0B3C26;font-weight:700;font-size:14px;text-decoration:none;padding:12px 22px;border-radius:10px;border:1.5px solid #0B3C26;">
        Neues Passwort festlegen
      </a>
      <p style="margin:22px 0 0;font-size:12px;color:#4B6156;">
        Falls du das nicht angefordert hast, kannst du diese E-Mail ignorieren – dein aktuelles Passwort bleibt unverändert.
      </p>
    </div>
  </div>
</div>
```
