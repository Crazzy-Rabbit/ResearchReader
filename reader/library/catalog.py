"""Local catalog. Curated by file digest, so changes in SQLite numbering are harmless."""
import csv
import re
import json
from pathlib import Path

CATALOG = {}
catalog_path=Path(__file__).resolve().parents[1]/'resources'/'catalog.csv'
if catalog_path.is_file():
    with catalog_path.open(encoding="utf-8",newline="") as f:
        CATALOG={r['sha256']:r for r in csv.DictReader(f)}

# Suggestions only for titles outside the reviewed collection.
RULES = [
    ("SMR 与因果推断", r"\b(?:SMR|GSMR|HEIDI|OPERA)\b|mendelian randomi[zs]ation|孟德尔随机化"),
    ("精细定位与共定位", r"fine[- ]?mapping|co-?locali[sz]ation|精细定位|共定位"),
    ("PRS 与风险预测", r"polygenic (?:risk|score|prediction)|\bPRS\b|多基因风险"),
    ("TWAS 与基因定位", r"transcriptome.wide association|\bTWAS\b"),
    ("单细胞与空间组学", r"single[ -](cell|nucleus)|spatial transcriptom|单细胞|空间组学"),
    ("群体多组学 QTL", r"\b\w{0,5}QTLs?\b|quantitative trait loci|数量性状位点"),
    ("跨族裔 GWAS", r"(?:multi|cross|trans)[\- ]?(?:ancestr|ethnic|population)|跨族裔|多族裔"),
    ("听力与耳鸣", r"hearing loss|hearing impairment|tinnitus|听力|耳鸣"),
    ("克隆造血与嵌合变异", r"clonal h[a]?ematopoiesis|mosaic chromosom|克隆造血"),
    ("罕见与结构变异", r"rare variant|structural variant|结构变异|罕见变异"),
    ("遗传力与遗传相关", r"heritability|genetic correlation|遗传力|遗传相关"),
    ("群体遗传学", r"population genetics|natural selection|population structure|群体遗传"),
    ("复杂性状 GWAS", r"\bGWAS\b|genome[- ]wide association|全基因组关联"),
    ("多组学与疾病", r"multi[- ]?omic|proteom|metabolom|多组学"),
]
TOPICS = ["群体遗传学", "跨族裔 GWAS", "SMR 与因果推断", "群体多组学 QTL",
          "单细胞与空间组学", "精细定位与共定位", "TWAS 与基因定位", "遗传力与遗传相关",
          "统计遗传方法", "PRS 与风险预测", "复杂性状 GWAS", "克隆造血与嵌合变异",
          "听力与耳鸣", "罕见与结构变异", "多组学与疾病", "生物样本库与队列"]


SECTIONS = {
    "群体与数量遗传学": ("群体遗传学", "遗传力与遗传相关", "罕见与结构变异"),
    "跨族裔与疾病 GWAS": ("跨族裔 GWAS", "复杂性状 GWAS", "克隆造血与嵌合变异", "听力与耳鸣", "生物样本库与队列"),
    "SMR 与因果推断": ("SMR 与因果推断", "TWAS 与基因定位"),
    "多组学与 QTL": ("群体多组学 QTL", "单细胞与空间组学", "多组学与疾病"),
    "统计遗传方法": ("统计遗传方法", "精细定位与共定位", "PRS 与风险预测"),
}
SECTION_OF = {topic: group for group, topics in SECTIONS.items() for topic in (*topics, group)}


def section(r):
    category = r["category"]
    tags = [s.strip() for s in re.split(r"[,，、;；]", r["tags"])]
    if "学位论文" in [category, *tags] or re.search(r"毕业论文|硕士论文|博士论文|学位论文", category):
        return "学位论文"
    if category and not category.lower().startswith("pub "):
        return SECTION_OF.get(category, category)
    return next((SECTION_OF[t] for t in tags if t in SECTION_OF), "未分类")


def classify(title, sha="", source="", fallback="", tags=""):
    entry = CATALOG.get(sha)
    topic = entry["topic"] if entry else next((k for k, p in RULES if re.search(p, title.replace("_", " "), re.I)), "")
    if not topic and source:
        alias = Path(source.splitlines()[0]).stem.replace("_", " ")
        topic = next((k for k, p in RULES if re.search(p, alias, re.I)), "")
    pubs = [part for line in source.splitlines() for part in Path(line).parts[:-1]
            if part.lower().startswith("pub ")]
    thesis = bool(re.search(r"(?i)(?:^|[\\/])(?:thes[ie]s|dissertations?|毕业论文|学位论文|硕士论文|博士论文)(?:[\\/]|$)", source)
                  or re.search(r"毕业论文|学位论文|博士论文|硕士论文|\b(?:ph\.?d\.?|doctoral|master['’]?s?) (?:thesis|dissertation)\b", title, re.I))
    if thesis:
        tags = tags + ",学位论文"
    category = pubs[0] if pubs else topic or ("学位论文" if thesis else fallback)
    labels = [tags, topic if pubs else "", *pubs[1:], entry["tags"] if entry else ""]
    labels = [x.strip() for x in re.split(r"[,，、;；]", ",".join(labels)) if x.strip()]
    return category, ", ".join(dict.fromkeys(x for x in labels if x != category))


def migrate(db):
    """Preserve all original rows, attachment paths, and existing user notes."""
    columns = {c[1] for c in db.execute("PRAGMA table_info(papers)")}
    if "nickname" not in columns:
        db.execute("ALTER TABLE papers ADD COLUMN nickname TEXT NOT NULL DEFAULT ''")
    if "parent_id" in columns:
        return
    db.execute("BEGIN IMMEDIATE")
    db.execute("ALTER TABLE papers ADD COLUMN parent_id INTEGER")
    db.execute("ALTER TABLE papers ADD COLUMN kind TEXT DEFAULT ''")
    if "relevance" in columns:
        db.execute("ALTER TABLE papers DROP COLUMN relevance")
    for r in db.execute("SELECT * FROM papers").fetchall():
        if r["digest"] not in CATALOG or not r["source"]:
            continue
        category, tags = classify(r["title"], r["digest"], r["source"], r["category"], r["tags"])
        db.execute("UPDATE papers SET category=?,tags=? WHERE id=?", (category, tags, r["id"]))
        draft = db.execute("SELECT payload FROM drafts WHERE slot=?", (str(r["id"]),)).fetchone()
        if draft and (data := json.loads(draft[0])):
            for k, v in (("category", category), ("tags", tags)):
                if data.get(k) == r[k]:
                    data[k] = v
            db.execute("UPDATE drafts SET payload=? WHERE slot=?", (json.dumps(data, ensure_ascii=False), str(r["id"])))
    group_files(db)


def group_files(db, existing=()):
    rows = db.execute("SELECT * FROM papers WHERE parent_id IS NULL AND digest!=''").fetchall()
    rows = [r for r in rows if not dict(r).get('trashed')]
    ids = {r["digest"]:r["id"] for r in rows}
    protected = {str(d[0]) for d in db.execute("SELECT slot FROM drafts WHERE payload!='{}'")}
    protected.update(str(r[0]) for r in db.execute("SELECT DISTINCT parent_id FROM papers WHERE parent_id IS NOT NULL"))
    # Auto-sync may attach newly imported supplements, never prior independent records.
    protected.update(map(str, existing))
    # Only pair an unambiguous _SoM in the same directory with its exact basename.
    stems = {}
    for r in rows:
        for path in r["source"].splitlines():
            p = Path(path)
            stem = re.sub(r"_paper$", "", p.stem.strip(), flags=re.I).casefold()
            if p.is_absolute() and not stem.endswith("_som"):
                stems.setdefault((p.parent, stem), set()).add(r["id"])
    for r in rows:
        if dict(r).get('images','[]') != '[]' or dict(r).get('favorite') or dict(r).get('status')=='在读':
            continue
        if str(r["id"]) in protected or r["meeting"] != "未评价" or any(
                r[k] for k in ("read_date","question","methods","findings","insight")):
            continue
        entry = CATALOG.get(r["digest"], {})
        parent = ids.get(entry.get("parent"))
        kind = entry.get("kind") or "补充材料"
        if not parent and r["source"]:
            p = Path(r["source"].splitlines()[0])
            stem = p.stem.strip().casefold()
            if stem.endswith("_som"):
                key = re.sub(r"_paper$", "", stem[:-4])
                candidates = stems.get((p.parent, key), set())
                if len(candidates) == 1:
                    parent = next(iter(candidates))
        if parent and parent != r["id"]:
            db.execute("UPDATE papers SET parent_id=?,kind=? WHERE id=?", (parent, kind, r["id"]))
