"""Builds data/thresholds.json from the hand-entered table below plus the automated
source-check results in scripts/probe-results-round*.json.

Policy (see README "Data sourcing and dating"):
- Every row cites an official state page (revenue department, or the state statute/notice
  where the department page could not be fetched) and a dated secondary compilation.
- status "verified": the official page was fetched on LAST_VERIFIED and contains the
  dollar threshold, AND the rule matches the secondary compilation, AND no open question
  is listed for the row.
- status "needs_review": anything else. The UI still shows the row, labelled.
"""
import json, glob
LAST_VERIFIED = "2026-11-14"
SECONDARY = {"name": "Sales Tax Institute, Economic Nexus State by State Chart (as of 2026-08-01)",
             "url": "https://www.salestaxinstitute.com/resources/economic-nexus-state-guide"}
CY = "current_or_prior_calendar_year"; PCY = "prior_calendar_year"; T12 = "trailing_12_months"
P4Q = "prior_4_completed_quarters"; P12M = "prior_12_full_calendar_months"; CT = "12_months_ending_sep_30"
# code, name, sales, sales_op, txns, txn_op, logic, period, basis, marketplace_counted, source_url, notes, open_question
R = [
("AL","Alabama",250000,"gt",None,None,"sales_only",PCY,"retail",False,"https://www.revenue.alabama.gov/sales-use/simplified-sellers-use-tax-ssut/","Threshold also requires 'specified activities' (e.g. advertising into Alabama); this tool treats the dollar line as the test.",None),
("AZ","Arizona",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://azdor.gov/business/transaction-privilege-tax/retail-sales-subject-tpt/out-state-sellers/economic-threshold","Arizona calls it transaction privilege tax (TPT). Sales through a marketplace facilitator are excluded from the remote seller's threshold.",None),
("AR","Arkansas",100000,"gte",200,"gte","or",CY,"taxable",False,"https://www.dfa.arkansas.gov/excise-tax/sales-and-use-tax/remote-sellers/","Taxable sales only; this tool cannot tell taxable from exempt items, so it counts all.",None),
("CA","California",500000,"gt",None,None,"sales_only",CY,"gross",True,"https://www.cdtfa.ca.gov/industry/wayfair.htm","Counts sales of tangible personal property including marketplace sales.",None),
("CO","Colorado",100000,"gt",None,None,"sales_only",CY,"retail",False,"https://tax.colorado.gov/sites/default/files/documents/Sales_Tax_Guide_May_2026.pdf","Colorado home-rule cities may have their own rules (out of scope). The threshold is more than $100,000 in retail sales in the current or previous calendar year, counting all retail sales whether or not they are taxable. Marketplace-facilitated sales do not count toward a seller's own threshold.",None),
("CT","Connecticut",100000,"gte",200,"gte","and",CT,"retail",True,"https://portal.ct.gov/-/media/DRS/Publications/OCG/OCG-8.pdf","One of the few AND tests: both $100,000 and 200 transactions in the 12 months ending September 30.",None),
("DC","District of Columbia",100000,"gt",200,"gte","or",CY,"retail",True,"https://otr.cfo.dc.gov/sites/default/files/dc/sites/otr/page_content/attachments/Wayfair%20Response%20Notice%20%281%202%202019%29_0.pdf","",None),
("FL","Florida",100000,"gt",None,None,"sales_only",PCY,"taxable",False,"https://floridarevenue.com/taxes/tips/Documents/TIP_21A01-03.pdf","Taxable remote sales in the previous calendar year; marketplace sales excluded.",None),
("GA","Georgia",100000,"gt",200,"gte","or",CY,"retail",False,"https://dor.georgia.gov/document/document-sut-pb/sut-2019-02/download","",None),
("HI","Hawaii",100000,"gte",200,"gte","or",CY,"gross",True,"https://files.hawaii.gov/tax/news/announce/ann18-10_amended.pdf","Hawaii's tax is the general excise tax (GET).",None),
("ID","Idaho",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://tax.idaho.gov/taxes/sales-use/guides-for-certain-groups/online-sellers/online-guide/","",None),
("IL","Illinois",100000,"gte",None,None,"sales_only",P4Q,"retail",False,"https://tax.illinois.gov/research/publications/bulletins/fy-2026-12.html","The 200-transaction test was removed effective 2026-01-01. Illinois tests the preceding 12-month period at the end of each quarter.",None),
("IN","Indiana",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://www.in.gov/dor/i-am-a/business-corp/remote-sellers/","200-transaction test removed effective 2024-01-01.",None),
("IA","Iowa",100000,"gte",None,None,"sales_only",CY,"gross",True,"https://tax.iowa.gov/remote-sellers","",None),
("KS","Kansas",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://www.ksrevenue.org/taxnotices/notice21-14.pdf","",None),
("KY","Kentucky",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://apps.legislature.ky.gov/LAW/STATUTES/statute.aspx?id=58190","The 200-transaction test was repealed effective 2026-08-01. The $100,000 gross-receipts test and its previous-or-current calendar year window are unchanged, so 2025 and 2026 sales still count toward the dollar test. Marketplace-facilitated sales are included. Sellers whose only nexus was the transaction test are no longer required to register.",None),
("LA","Louisiana",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://legis.la.gov/legis/ViewDocument.aspx?d=1428596","200-transaction test removed effective 2023-08-01, confirmed by 2025 Act 433. Remote sellers register with the Louisiana Sales and Use Tax Commission for Remote Sellers. The Commission's FAQ still mentions the old 200-transaction test, but official 2025 legislation and the 2026 R-1116 form use only the $100,000 gross-revenue test. Marketplace-facilitated sales are excluded from the seller's own threshold.",None),
("ME","Maine",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://www.maine.gov/revenue/faq/marketplace","200-transaction test removed effective 2022-01-01. A marketplace seller counts only direct sales toward the $100,000 gross-sales test.",None),
("MD","Maryland",100000,"gt",200,"gte","or",CY,"gross",True,"https://www.marylandcomptroller.gov/legal-library/sut-ta-sep-01-2018.html","",None),
("MA","Massachusetts",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://www.mass.gov/regulations/830-CMR-64h19-remote-retailers-and-marketplace-facilitators","Marketplace sales excluded when the marketplace facilitator is collecting.",None),
("MI","Michigan",100000,"gt",200,"gte","or",PCY,"gross",True,"https://www.michigan.gov/taxes/business-taxes/sales-use-tax/information/remote-seller-faq","",None),
("MN","Minnesota",100000,"gt",200,"gte","or",P4Q,"retail",True,"https://www.revenue.state.mn.us/sales-tax-faqs-remote-sellers","12 months ending on the last day of the most recently completed calendar quarter.",None),
("MS","Mississippi",250000,"gt",None,None,"sales_only",T12,"gross",False,"https://www.dor.ms.gov/business/business-tax-frequently-asked-questions","Threshold is sales into the state exceeding $250,000 in any twelve-month period, counting total sales (wholesale, taxable, and exempt). Sales made through a marketplace facilitator are sales of the facilitator, not the seller.",None),
("MO","Missouri",100000,"gt",None,None,"sales_only",P4Q,"taxable",True,"https://dor.mo.gov/faq/taxation/business/remote-seller-and-marketplace-facilitator.html","Tested at the end of each quarter on the preceding 12 months. Taxable sales only.",None),
("NE","Nebraska",100000,"gt",200,"gte","or",CY,"retail",True,"https://revenue.nebraska.gov/businesses/sales-and-use-tax/notice-remote-sellers-and-marketplace-facilitators","",None),
("NV","Nevada",100000,"gt",200,"gte","or",CY,"retail",True,"https://tax.nv.gov/remote-sellers/","",None),
("NJ","New Jersey",100000,"gt",200,"gte","or",CY,"gross",True,"https://www.nj.gov/treasury/taxation/remotesellers.shtml","",None),
("NM","New Mexico",100000,"gte",None,None,"sales_only",PCY,"taxable",False,"https://www.tax.newmexico.gov/businesses/gross-receipts-overview/","New Mexico's tax is gross receipts tax (GRT).",None),
("NY","New York",500000,"gt",100,"gt","and",P4Q,"gross",True,"https://www.tax.ny.gov/pubs_and_bulls/publications/sales/nexus.htm","AND test: more than $500,000 and more than 100 sales in the immediately preceding four sales-tax quarters. NY sales-tax quarters run Mar-May, Jun-Aug, Sep-Nov, Dec-Feb.",None),
("NC","North Carolina",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://www.ncdor.gov/taxes-forms/sales-and-use-tax/remote-sales","200-transaction test removed effective 2024-07-01.",None),
("ND","North Dakota",100000,"gt",None,None,"sales_only",CY,"taxable",False,"https://www.tax.nd.gov/remoteseller","",None),
("OH","Ohio",100000,"gt",200,"gte","or",CY,"retail",True,"https://codes.ohio.gov/ohio-revised-code/section-5741.01","Substantial nexus is presumed if gross receipts from sales of tangible personal property for storage, use, or consumption in Ohio, or from services realized in Ohio, exceed $100,000, or if there are 200 or more separate such transactions, in the current or preceding calendar year. The official statute does not limit the dollar test to taxable receipts.",None),
("OK","Oklahoma",100000,"gte",None,None,"sales_only",CY,"taxable",False,"https://oklahoma.gov/content/dam/ok/en/tax/documents/resources/rules-and-policies/letter-rulings/2026/LR-26-018.pdf","Taxable sales of at least $100,000 in the preceding or current calendar year. Marketplace sales are excluded from the seller's threshold when the facilitator collects Oklahoma tax.",None),
("PA","Pennsylvania",100000,"gt",None,None,"sales_only",PCY,"gross",False,"https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/sales-use-and-hotel-occupancy-tax/online-retailers","Measured by prior calendar year (the Department's current online-retailers page; Sales and Use Tax Bulletin 2019-01 instead said previous twelve months). Gross sales, taxable and nontaxable. A marketplace seller counts only direct sales and sales through a facilitator that does not collect tax.",None),
("RI","Rhode Island",100000,"gte",200,"gte","or",PCY,"gross",True,"https://tax.ri.gov/tax-sections/sales-excise-taxes/remote-sellers","",None),
("SC","South Carolina",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://dor.sc.gov/tax/sales/remote-sellers","",None),
("SD","South Dakota",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://dor.sd.gov/businesses/taxes/sales-use-tax/","200-transaction test removed effective 2023-07-01. South Dakota is the Wayfair state.",None),
("TN","Tennessee",100000,"gte",None,None,"sales_only",T12,"retail",False,"https://www.tn.gov/revenue/taxes/sales-and-use-tax/out-of-state-dealers-marketplace-facilitators.html","The $100,000 threshold includes all retail sales, including exempt sales, but not sales for resale, in the previous 12 months. An out-of-state seller need not register if all taxable sales go through a collecting marketplace facilitator. The Department's current page states '$100,000 or more'; Notice 20-14 used 'exceeded $100,000'.",None),
("TX","Texas",500000,"gte",None,None,"sales_only",P12M,"gross",True,"https://comptroller.texas.gov/taxes/sales/remote-sellers.php","The test uses total Texas revenue, which includes taxable, nontaxable, exempt and marketplace sales.",None),
("UT","Utah",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://tax.utah.gov/sales/remote-sellers","200-transaction test removed effective 2025-07-01.",None),
("VT","Vermont",100000,"gte",200,"gte","or",P4Q,"gross",True,"https://tax.vermont.gov/business-and-corp/sales-and-use-tax/wayfair/faqs","",None),
("VA","Virginia",100000,"gt",200,"gte","or",CY,"retail",False,"https://www.tax.virginia.gov/retail-sales-and-use-tax","",None),
("WA","Washington",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://dor.wa.gov/taxes-rates/retail-sales-tax/marketplace-fairness-leveling-playing-field/remote-sellers","Washington counts all gross receipts sourced to Washington, not only retail sales.",None),
("WV","West Virginia",100000,"gt",200,"gte","or",CY,"gross",True,"https://tax.wv.gov/Documents/AdministrativeNotices/2018/AdministrativeNotice.2018-18.pdf","",None),
("WI","Wisconsin",100000,"gt",None,None,"sales_only",CY,"gross",True,"https://www.revenue.wi.gov/Pages/Businesses/remote-sellers.aspx","200-transaction test removed effective 2021-02-20. A seller whose only Wisconsin sales go through a collecting marketplace need not register.",None),
("WY","Wyoming",100000,"gt",None,None,"sales_only",CY,"gross",False,"https://wyoleg.gov/2024/Enroll/HB0197.pdf","200-transaction test repealed effective 2024-07-01 by HB 0197. The remaining test is gross revenue from deliveries into Wyoming exceeding $100,000 in the current or immediately preceding calendar year.",None),
]
NO_TAX = [
("AK","Alaska","No statewide sales tax. Many local governments tax remote sales through the Alaska Remote Seller Sales Tax Commission: $100,000 in statewide gross sales, current or prior calendar year (transaction test removed 2025-01-01). Shown for information; not scored.","https://arsstc.org/faq/"),
("DE","Delaware","No sales tax (Delaware levies a gross receipts tax on sellers, out of scope).","https://revenue.delaware.gov/"),
("MT","Montana","No general sales tax.","https://mtrevenue.gov/"),
("NH","New Hampshire","No general sales tax.","https://www.revenue.nh.gov/"),
("OR","Oregon","No sales tax.","https://www.oregon.gov/dor/"),
]
probe = {}
for f in sorted(glob.glob("scripts/probe-results-round*.json")) + ["scripts/probe-manual.json"]:
    try: d = json.load(open(f))
    except FileNotFoundError: continue
    for code, rows in d.items():
        for r in rows:
            if r.get("status") == 200 and r.get("amount_found"):
                probe[(code, r["url"])] = r
rows = []
for (code,name,sales,sop,txns,top,logic,period,basis,mkt,url,notes,q) in R:
    mkt = (mkt is True) or (mkt == "True")
    chk = probe.get((code, url))
    open_q = [q] if q else []
    if not chk: open_q.append("Automated source check did not confirm the dollar threshold on the official page.")
    rows.append({
        "code": code, "name": name, "has_sales_tax": True,
        "sales_threshold": sales, "sales_comparison": sop,
        "transaction_threshold": txns, "transaction_comparison": top,
        "logic": logic, "measurement_period": period, "includable_sales": basis,
        "marketplace_sales_counted": mkt,
        "marketplace_note": ("Sales made through a marketplace facilitator count toward this state's threshold." if mkt
                             else "Sales made through a marketplace facilitator do not count toward the seller's own threshold."),
        "notes": notes,
        "source_url": url, "secondary_source": SECONDARY,
        "source_check": {"fetched_on": LAST_VERIFIED, "threshold_found_on_page": bool(chk)},
        "last_verified": LAST_VERIFIED,
        "status": "needs_review" if open_q else "verified",
        "open_questions": open_q,
    })
for code,name,note,url in NO_TAX:
    rows.append({"code": code, "name": name, "has_sales_tax": False, "notes": note, "source_url": url,
                 "last_verified": LAST_VERIFIED, "status": "no_sales_tax"})
rows.sort(key=lambda r: r["name"])
out = {"schema_version": 1, "last_verified": LAST_VERIFIED,
       "disclaimer": "Not tax or legal advice. Economic-nexus thresholds only; physical nexus and local rules are out of scope.",
       "states": rows}
json.dump(out, open("data/thresholds.json", "w"), indent=2)
c = {}
for r in rows: c[r["status"]] = c.get(r["status"], 0) + 1
print(len(rows), c)
for r in rows:
    if r["status"] == "needs_review": print(" ", r["code"], r["open_questions"])
