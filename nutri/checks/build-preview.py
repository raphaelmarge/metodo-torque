"""Build a self-contained DEMO ONLY review of the actual static source.

No backend configuration, service worker or patient data is embedded.
Useful for visual review when the execution host cannot bind a local server.
"""
from pathlib import Path
import base64
import re
import argparse

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--output", type=Path, help="Output directory for the isolated HTML preview")
parser.add_argument("--questionnaires", action="store_true", help="Preview both sides of the questionnaire workflow")
args = parser.parse_args()

# The preview shares one in-memory demo session across both roles. All forms,
# actions and snapshots are rendered by the production questionnaire modules.
questionnaire_shell = r"""
function render(){
  const isNutri = S.role === 'nutri';
  S.page = isNutri ? 'questionnaires' : 'forms';
  const roles = [['nutri','Nutricionista'],['patient','Paciente']];
  const buttons = roles.map(([id,label]) =>
    '<button class="btn ' + (id === S.role ? 'primary' : 'ghost') + '" type="button" data-preview-role="' + id +
    '" aria-pressed="' + (id === S.role) + '">' + label + '</button>').join('');
  const patients = isNutri ? '' : '<label>Paciente de demonstração<select id="preview-patient">' +
    S.patients.map(person => '<option value="' + esc(person.id) + '"' + (S.selected === person.id ? ' selected' : '') +
      '>' + esc(person.name) + '</option>').join('') + '</select></label>';
  $('#app').innerHTML = '<main class="questionnaire-preview"><header><div class="wordmark"><span class="mark">T</span>torque<span> nutri</span></div>' +
    '<span class="sub">Demonstração com dados fictícios</span></header><nav aria-label="Perfil da demonstração" class="preview-role-picker">' +
    buttons + '</nav>' + patients + P.views[S.page]() + '</main>';
  P.bind();
  for (const button of document.querySelectorAll('[data-preview-role]')) {
    button.onclick = () => {
      if(S.busy)return;
      S.role = button.dataset.previewRole;
      render();
      document.querySelector('[data-preview-role="' + S.role + '"]').focus({preventScroll:true});
      scrollTo(0,0);
    };
  }
  const selector = $('#preview-patient');
  if (selector) selector.onchange = () => {
    if(S.busy)return;
    S.selected = selector.value;
    render();
  };
  if(S.busy)lockUI();
}
"""

root = Path(__file__).resolve().parent.parent
dist = root / "dist" if (root / "dist").is_dir() else root
out = args.output or root / "review"
out.mkdir(parents=True, exist_ok=True)

def data_uri(path, mime):
    return "data:" + mime + ";base64," + base64.b64encode(path.read_bytes()).decode()

css = ""
for weight in [400, 500, 600, 700, 800]:
    font = dist / f"assets/fonts/files/archivo-latin-{weight}-normal.woff2"
    css += "@font-face{font-family:Archivo;font-style:normal;font-weight:" + str(weight) + ";src:url(" + data_uri(font, "font/woff2") + ") format('woff2');font-display:swap}"
css += "\n".join((dist / name).read_text(encoding="utf-8") for name in ["style.css", "patient.css", "follow-up.css", "meal-plan.css", "prescription-workspace.css", "food-catalog.css"])
scripts = ["window.TORQUE_NUTRI_DEMO_ROLE='patient';"]
for name in ["vendor/receitas-db.js", "vendor/composicao-corporal.js", "vendor/nutricao-core.js",
             "vendor/medalhas-core.js", "vendor/identidade-marca.js", "vendor/alimentos-db.js", "food-catalog-data.js"]:
    if not (args.questionnaires and name == "food-catalog-data.js"):
        scripts.append((dist / name).read_text(encoding="utf-8"))
modules = []
for name in ["food-measures.js", "food-catalog.js", "food-substitutions.js", "food-substitution-ui.js", "care-progress.js", "journal-model.js", "food-journal.js", "recipe-composition.js", "plan-recipes.js",
             "skinfolds.js", "assessment.js", "vendor/medalha-visual.js", "shopping.js", "shopping-planner.js", "day-summary.js", "prescription.js", "plan-changes.js", "patient-food-choices.js", "patient-experience.js",
             "notifications.js", "schedule.js", "finance.js", "follow-up.js", "reminders.js", "reminder-settings.js", "settings.js",
             "consultation.js", "questionnaire-response.js", "questionnaire-builder.js", "questionnaire-templates.js",
             "questionnaire-dashboard.js", "questionnaire-workspace.js", "platform.js", "app.js"]:
    source = (dist / name).read_text(encoding="utf-8")
    exports = re.findall(r"\bexport (?:async )?(?:function|const|class) (\w+)", source)
    source = re.sub(r"^import .+?;\s*$", "", source, flags=re.M)
    source = re.sub(r"\bexport (?=(?:async function|function|const) )", "", source)
    # ESM metadata is not legal in the portable classic-script bundle. The
    # demonstration never registers a worker or requests notification consent.
    source = source.replace("import.meta.url", "window.location.href")
    if name == "patient-experience.js" and not args.questionnaires:
        source = source.replace("assets/nutrition-cover.png", data_uri(dist / "assets/nutrition-cover.png", "image/png"))
    if name == "app.js":
        if not args.questionnaires:
            source = source.replace("assets/larissa-macedo.jpeg", data_uri(dist / "assets/larissa-macedo.jpeg", "image/jpeg"))
        source = source.replace("registerReminderWorker(appBase);", "")
        source = re.sub(r"^navigator\.serviceWorker\?\.addEventListener.*$", "", source, flags=re.M)
        source = re.sub(r"^if\('serviceWorker' in navigator\).*$", "", source, flags=re.M)
        if args.questionnaires:
            source, count_render = re.subn(r"^function render\(\).*?(?=^function bind\()", lambda _: questionnaire_shell, source, flags=re.M | re.S)
            source, count_start = re.subn(r"^start\(\)\.catch\([^\n]*\);$", "seedDemo();render();", source, flags=re.M)
            if count_render != 1 or count_start != 1:
                raise ValueError("Cannot locate the app entry point and renderer for the questionnaire preview")
        else:
            source = source.replace("role:'nutri',page:'overview'", "role:'patient',page:'today'")
        # A portable review must not initiate real authentication.
        source = source.replace("window.TORQUE_NUTRI_CONFIG||{}", "{}")
    if exports:
        # Each ESM's private helpers keep their own scope in the portable bundle.
        modules.append("const {" + ",".join(exports) + "}=(()=>{\n" + source + "\nreturn {" + ",".join(exports) + "};})();")
    else:
        modules.append(source)
scripts.append("(()=>{\n" + "\n".join(modules) + "\n})();")
html = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Torque Nutri · Prévia local demonstrativa</title><style>' + css + '</style><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><dialog id="modal"><div id="modal-body"></div></dialog>'
if args.questionnaires:
    security = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; form-action 'none'; base-uri 'none'">"""
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + security)
    html = html.replace('Torque Nutri · Prévia local demonstrativa', 'Torque Nutri · Questionários')
    css_preview = """
    .questionnaire-preview{width:min(100% - 40px,1060px);margin:auto;padding:24px 0 60px}
    .questionnaire-preview>header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
    .questionnaire-preview .preview-role-picker{display:inline-flex;align-items:center;gap:4px;margin:16px 0 4px;padding:4px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
    .preview-role-picker .btn{min-height:42px;padding:8px 14px;border:0}
    .preview-role-picker .btn[aria-pressed="false"]{background:transparent;color:var(--muted)}
    .questionnaire-preview>label{max-width:360px}
    @media(max-width:600px){.questionnaire-preview{width:calc(100% - 28px);padding-top:16px}}
    """
    html = html.replace('</style>', css_preview + '</style>', 1)
for script in scripts:
    html += "<script>" + script.replace("</script", "<\\/script") + "</script>"
html += "</body></html>"
target = out / ("torque-nutri-questionarios.html" if args.questionnaires else "torque-nutri-preview.html")
target.write_text(html, encoding="utf-8")
print(f"Demo-only preview: {target} ({target.stat().st_size} bytes)")
