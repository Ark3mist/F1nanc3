"""Regenerates the fictional PDFs. Dev-only: pip install reportlab pypdf."""
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "sample_data"


def pdf(name, rows):
    c = canvas.Canvas(str(OUT / name), pagesize=A4, invariant=1)
    c.setFont("Helvetica", 9)
    y = 800
    for row in rows:
        for x, text, right in row:
            (c.drawRightString if right else c.drawString)(x, y, text)
        y -= 16
    c.save()


def t(date, desc, amt, bal=""):
    row = [(40, date, False), (110, desc, False), (430, amt, True)]
    return row + ([(540, bal, True)] if bal else [])


L = lambda s: [(40, s, False)]
pdf("dummy_bank.pdf", [
    L("DUMMY BANK BERHAD - FICTIONAL SAMPLE DATA"), L("Statement Date: 31/01/2027"),
    t("Date", "Description", "Amount", "Balance"),
    [(110, "OPENING BALANCE", False), (540, "5,000.00", True)],
    t("28/12", "SALARY ACME AIR SDN BHD", "8,500.00+", "13,500.00"),
    t("02/01", "HOUSING LOAN REPAYMENT", "1,650.00", "11,850.00"),
    t("05/01", "SALE DEBIT", "188.40", "11,661.60"), [(110, "JAYA GROCER BANGSAR", False)],
    t("09/01", "DUITNOW TRANSFER ALI", "120.00", "11,781.60"),
    [(110, "CLOSING BALANCE", False), (540, "11,781.60", True)],
])
pdf("dummy_cc_statement.pdf", [
    L("DUMMY CARD - FICTIONAL SAMPLE DATA"), L("Statement Date 20 DEC 2026   Payment Due Date 10 JAN 2027"),
    L("Credit Limit 20,000.00"), L("SAMPLE VISA **0000-0000-0000-1111** SAMPLE PERSON"),
    [(40, "22 NOV", False), (90, "21 NOV", False), (140, "NETFLIX.COM", False), (540, "54.90", True)],
    [(40, "25 NOV", False), (90, "24 NOV", False), (140, "AMAZON US USD 10.00", False), (540, "44.85", True)],
    [(40, "01 DEC", False), (90, "30 NOV", False), (140, "PAYMENT RECEIVED - THANK YOU", False), (540, "1,600.00 CR", True)],
    [(40, "15 DEC", False), (90, "15 DEC", False), (140, "RETAIL INTEREST CHARGES", False), (540, "41.85", True)],
    L("TOTAL 141.60"),
])
pdf("dummy_payslip.pdf", [
    L("ACME AIR SDN BHD - FICTIONAL PAYSLIP"), L("Pay Date: 25/11/2026"),
    t("", "Basic Salary", "9,000.00"), t("", "Flight Allowance", "1,800.00"), t("", "Gross Pay", "10,800.00"),
    t("", "EPF", "1,188.00"), t("", "PCB Tax", "1,112.00"), t("", "Total Deductions", "2,300.00"),
    t("", "Net Pay", "8,500.00"),
    L("Contribution    Current    Year To Date"), L("Employee EPF 1,188.00 13,068.00"),
])
w = PdfWriter(clone_from=PdfReader(OUT / "dummy_bank.pdf"))
w.encrypt("dummy123", algorithm="RC4-128")
w.write(OUT / "dummy_bank_locked.pdf")
