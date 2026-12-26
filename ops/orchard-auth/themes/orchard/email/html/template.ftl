<#macro emailLayout>
<!doctype html>
<html lang="${locale.language}" dir="${(ltr)?then('ltr','rtl')}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <style>
    body, table, td, p, a { font-family: Verdana, Arial, sans-serif; }
    .letter p { color: #3f2832; font-size: 17px; line-height: 1.6; margin: 0 0 20px; }
    .letter a { background: #1f7a45; border: 2px solid #f6c25a; border-radius: 4px; color: #ffffff !important; display: inline-block; font-size: 17px; font-weight: bold; padding: 13px 24px; text-decoration: none; }
    .letter .orchard-note { color: #74402e; font-size: 14px; line-height: 1.55; margin: 0 0 10px; }
    @media only screen and (max-width: 620px) {
      .frame { width: 100% !important; }
      .paper { padding: 28px 22px 22px !important; }
    }
  </style>
</head>
<body style="background-color:#0f1430; margin:0; padding:0; width:100%;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="#0f1430" style="background-color:#0f1430;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table class="frame" role="presentation" border="0" cellpadding="0" cellspacing="0" width="580" style="border-collapse:separate; max-width:580px; width:580px;">
          <tr>
            <td align="center" bgcolor="#1b2650" style="background-color:#1b2650; border-bottom:4px solid #e9a545; color:#e8f0fb; font-family:Georgia, serif; font-size:30px; font-weight:bold; letter-spacing:2px; line-height:92px;">
              <img src="${properties.pictures}/mail-head.png" width="364" alt="Vespertine" style="border:0; display:block; height:auto; margin:0 auto; max-width:100%;">
            </td>
          </tr>
          <tr>
            <td class="paper" bgcolor="#f8e3ba" style="background-color:#f8e3ba; padding:36px 44px 28px;">
              <div class="letter">
                <#nested>
              </div>
              <div style="border-top:1px solid #d9b277; color:#74402e; font-size:13px; line-height:1.5; margin-top:24px; padding-top:16px;">
                Keep this message private to protect your account.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
</#macro>
