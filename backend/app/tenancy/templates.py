"""Industry starter templates. Pure data: adding an industry means adding one entry here.

Each template gives a new company a working factory model (machines, shifts, skilled workers,
materials, products with routings and bills of materials) and optional sample orders, so the
optimiser produces a meaningful schedule on day one. Everything can be edited afterwards.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from app.models.enums import Industry


@dataclass(frozen=True)
class Op:
    name: str
    machine_type: str
    setup_minutes: int
    run_minutes_per_unit: float
    skill: str | None = None


@dataclass(frozen=True)
class ProductSpec:
    code: str
    name: str
    operations: tuple[Op, ...]
    bom: tuple[tuple[str, float], ...] = ()   # (material code, qty per unit)
    unit: str = "pcs"


@dataclass(frozen=True)
class MaterialSpec:
    code: str
    name: str
    unit: str
    on_hand: float
    incoming: float = 0
    incoming_in_days: int | None = None


@dataclass(frozen=True)
class ShiftSpec:
    name: str
    start_hour: int
    end_hour: int
    days: tuple[int, ...] = (0, 1, 2, 3, 4, 5)   # Mon-Sat


@dataclass(frozen=True)
class OrderSpec:
    code: str
    product: str
    quantity: int
    priority: int
    due_in_days: int
    customer: str


@dataclass(frozen=True)
class IndustryTemplate:
    industry: Industry
    label: str
    description: str
    target_units_per_day: int
    machines: tuple[tuple[str, str, str], ...] = ()               # (code, name, machine_type)
    shifts: tuple[ShiftSpec, ...] = (ShiftSpec("Morning", 6, 14), ShiftSpec("Evening", 14, 22))
    crew: tuple[tuple[str, ...], ...] = ()                        # skills per worker, repeated on every shift
    materials: tuple[MaterialSpec, ...] = ()
    products: tuple[ProductSpec, ...] = ()
    sample_orders: tuple[OrderSpec, ...] = field(default=())


FURNITURE = IndustryTemplate(
    Industry.FURNITURE, "Furniture",
    "Wood and metal furniture: cutting, assembly, sanding, finishing and packing.", 300,
    machines=(("M01", "Cutting Machine M01", "cutting"), ("M05", "CNC Router M05", "cutting"),
              ("A01", "Assembly Station A01", "assembly"), ("A02", "Assembly Station A02", "assembly"),
              ("S02", "Sanding Station S02", "sanding"), ("M03", "Painting Machine M03", "painting"),
              ("P01", "Packing Line P01", "packing")),
    crew=(("cutting",), ("assembly", "sanding"), ("assembly",), ("painting",), ("sanding",), ()),
    materials=(MaterialSpec("OAK-PANEL", "Oak timber panel", "m2", 420, 200, 2),
               MaterialSpec("FASTENER", "Steel fasteners", "pcs", 8400),
               MaterialSpec("PRIMER", "Wood primer", "L", 86, 120, 3)),
    products=(
        ProductSpec("PRD-001", "Wooden Table", (Op("Cutting", "cutting", 15, 1.5), Op("Assembly", "assembly", 10, 3.0, "assembly"),
                                                Op("Sanding", "sanding", 5, 1.0, "sanding"), Op("Painting", "painting", 20, 2.0, "painting"),
                                                Op("Packing", "packing", 5, 0.5)),
                    (("OAK-PANEL", 1.8), ("FASTENER", 24), ("PRIMER", 0.4))),
        ProductSpec("PRD-002", "Wooden Chair", (Op("Cutting", "cutting", 10, 0.8), Op("Assembly", "assembly", 10, 1.5, "assembly"),
                                                Op("Sanding", "sanding", 5, 0.6, "sanding"), Op("Painting", "painting", 15, 0.8, "painting"),
                                                Op("Packing", "packing", 5, 0.3)),
                    (("OAK-PANEL", 0.6), ("FASTENER", 12), ("PRIMER", 0.2))),
        ProductSpec("PRD-003", "Oak Cabinet", (Op("Cutting", "cutting", 20, 2.0), Op("Assembly", "assembly", 15, 4.0, "assembly"),
                                               Op("Painting", "painting", 20, 2.5, "painting"), Op("Packing", "packing", 5, 0.6)),
                    (("OAK-PANEL", 3.2), ("FASTENER", 40), ("PRIMER", 0.7))),
        ProductSpec("PRD-004", "Office Desk", (Op("Cutting", "cutting", 15, 1.2), Op("Assembly", "assembly", 10, 2.0, "assembly"),
                                               Op("Packing", "packing", 5, 0.4)),
                    (("OAK-PANEL", 1.5), ("FASTENER", 30))),
        ProductSpec("PRD-005", "Shelving Unit", (Op("Cutting", "cutting", 10, 1.0), Op("Assembly", "assembly", 10, 1.2, "assembly"),
                                                 Op("Sanding", "sanding", 5, 0.5, "sanding"), Op("Packing", "packing", 5, 0.3)),
                    (("OAK-PANEL", 1.2), ("FASTENER", 16))),
    ),
    sample_orders=(OrderSpec("ORD-001", "PRD-001", 100, 5, 2, "Hotel Lanka"),
                   OrderSpec("ORD-002", "PRD-002", 50, 3, 4, "City Cafe"),
                   OrderSpec("ORD-003", "PRD-003", 20, 2, 6, "Home Living"),
                   OrderSpec("ORD-004", "PRD-004", 40, 3, 8, "Cowork Hub"),
                   OrderSpec("ORD-005", "PRD-005", 65, 4, 10, "Book Nook"),
                   OrderSpec("ORD-006", "PRD-002", 120, 4, 5, "City Schools")),
)

METAL = IndustryTemplate(
    Industry.METAL_FABRICATION, "Metal fabrication",
    "Sheet metal and tube work: laser cutting, bending, welding, powder coating and assembly.", 400,
    machines=(("LC-01", "Laser cutter 1", "cutting"), ("LC-02", "Laser cutter 2", "cutting"),
              ("PB-01", "Press brake 1", "bending"), ("WR-01", "Robot welder 1", "welding"),
              ("WR-02", "Robot welder 2", "welding"), ("PC-01", "Powder-coat line", "painting"),
              ("AS-01", "Assembly cell 1", "assembly"), ("PK-01", "Packing station", "packing")),
    shifts=(ShiftSpec("Day", 6, 14, tuple(range(7))), ShiftSpec("Evening", 14, 22, tuple(range(7)))),
    crew=(("welding", "assembly"), ("welding",), ("painting",), ("assembly",), ("cutting", "bending"), ()),
    materials=(MaterialSpec("STEEL-SHEET", "Steel sheet 2mm", "m2", 900, 600, 2),
               MaterialSpec("STEEL-TUBE", "Steel tube 25mm", "m", 4000, 3000, 2),
               MaterialSpec("POWDER-BLK", "Black powder coat", "kg", 600)),
    products=(
        ProductSpec("BRK-100", "Mounting bracket", (Op("Laser cut", "cutting", 10, 0.3), Op("Bend", "bending", 15, 0.4, "bending"),
                                                    Op("Powder coat", "painting", 20, 0.2, "painting"), Op("Pack", "packing", 5, 0.1)),
                    (("STEEL-SHEET", 0.1), ("POWDER-BLK", 0.05))),
        ProductSpec("ENC-200", "Electrical enclosure", (Op("Laser cut", "cutting", 15, 1.0), Op("Bend", "bending", 15, 1.2, "bending"),
                                                        Op("Weld seams", "welding", 20, 2.0, "welding"),
                                                        Op("Powder coat", "painting", 20, 0.8, "painting"),
                                                        Op("Assemble", "assembly", 10, 1.5, "assembly"), Op("Pack", "packing", 5, 0.3)),
                    (("STEEL-SHEET", 1.4), ("POWDER-BLK", 0.4))),
        ProductSpec("FRM-300", "Chair frame", (Op("Cut tube", "cutting", 10, 0.8), Op("Weld frame", "welding", 15, 1.5, "welding"),
                                               Op("Powder coat", "painting", 20, 0.5, "painting"), Op("Pack", "packing", 5, 0.3)),
                    (("STEEL-TUBE", 4.0), ("POWDER-BLK", 0.3))),
    ),
    sample_orders=(OrderSpec("SO-5001", "BRK-100", 500, 3, 2, "BuildRight"), OrderSpec("SO-5002", "ENC-200", 60, 5, 3, "PowerGrid"),
                   OrderSpec("SO-5003", "FRM-300", 150, 2, 4, "SeatCo"), OrderSpec("SO-5004", "ENC-200", 40, 3, 6, "Solar One"),
                   OrderSpec("SO-5005", "BRK-100", 800, 4, 5, "RackSys")),
)

FOOD = IndustryTemplate(
    Industry.FOOD_BEVERAGE, "Food & beverage",
    "Batch food production: mixing, proofing, baking, cooling and packaging across three shifts.", 5000,
    machines=(("MX-01", "Spiral mixer 1", "mixing"), ("MX-02", "Spiral mixer 2", "mixing"),
              ("PR-01", "Proofing chamber", "proofing"), ("OV-01", "Tunnel oven 1", "baking"),
              ("OV-02", "Deck oven 2", "baking"), ("CL-01", "Cooling spiral", "cooling"),
              ("PK-01", "Flow-wrap line", "packaging")),
    shifts=(ShiftSpec("Night", 22, 6, tuple(range(7))), ShiftSpec("Morning", 6, 14, tuple(range(7))),
            ShiftSpec("Afternoon", 14, 22, tuple(range(7)))),
    crew=(("mixing",), ("baking",), ("baking", "mixing"), ("packaging",)),
    materials=(MaterialSpec("FLOUR", "Wheat flour", "kg", 6000, 4000, 1),
               MaterialSpec("SUGAR", "Sugar", "kg", 1500), MaterialSpec("BUTTER", "Butter", "kg", 800, 500, 2)),
    products=(
        ProductSpec("BRD-01", "Sandwich loaf", (Op("Mix dough", "mixing", 10, 0.02, "mixing"), Op("Proof", "proofing", 0, 0.05),
                                                Op("Bake", "baking", 15, 0.04, "baking"), Op("Cool", "cooling", 0, 0.03),
                                                Op("Slice & pack", "packaging", 10, 0.02, "packaging")),
                    (("FLOUR", 0.45), ("SUGAR", 0.02), ("BUTTER", 0.01))),
        ProductSpec("BUN-02", "Burger bun (6 pack)", (Op("Mix dough", "mixing", 10, 0.02, "mixing"), Op("Proof", "proofing", 0, 0.04),
                                                      Op("Bake", "baking", 15, 0.03, "baking"), Op("Pack", "packaging", 10, 0.02, "packaging")),
                    (("FLOUR", 0.35), ("SUGAR", 0.03), ("BUTTER", 0.02))),
        ProductSpec("CKE-03", "Butter cookies (box)", (Op("Mix", "mixing", 10, 0.01, "mixing"), Op("Bake", "baking", 10, 0.02, "baking"),
                                                       Op("Cool", "cooling", 0, 0.02), Op("Pack", "packaging", 10, 0.02, "packaging")),
                    (("FLOUR", 0.2), ("SUGAR", 0.08), ("BUTTER", 0.1))),
    ),
    sample_orders=(OrderSpec("FB-9001", "BRD-01", 3000, 5, 1, "FreshMart"), OrderSpec("FB-9002", "BUN-02", 2000, 4, 2, "Grill House"),
                   OrderSpec("FB-9003", "CKE-03", 1500, 2, 4, "Tea Lounge"), OrderSpec("FB-9004", "BRD-01", 2500, 3, 3, "Corner Stores")),
)

APPAREL = IndustryTemplate(
    Industry.APPAREL, "Apparel & textile",
    "Garment production: cutting, sewing lines, embroidery, finishing and packing.", 2000,
    machines=(("CT-01", "Cutting table 1", "cutting"), ("CT-02", "Cutting table 2", "cutting"),
              ("SL-01", "Sewing line 1", "sewing"), ("SL-02", "Sewing line 2", "sewing"), ("SL-03", "Sewing line 3", "sewing"),
              ("EM-01", "Embroidery machine", "embroidery"), ("FN-01", "Pressing & finishing", "finishing"),
              ("PK-01", "Packing table", "packing")),
    crew=(("sewing",), ("sewing",), ("sewing", "embroidery"), ("cutting",), ("finishing",), ()),
    materials=(MaterialSpec("FAB-COT", "Cotton jersey fabric", "m", 12000, 8000, 3),
               MaterialSpec("THREAD", "Polyester thread", "cone", 900), MaterialSpec("BUTTON", "Buttons", "pcs", 40000)),
    products=(
        ProductSpec("TSH-01", "Crew-neck T-shirt", (Op("Cut", "cutting", 20, 0.05), Op("Sew", "sewing", 15, 0.12, "sewing"),
                                                    Op("Press", "finishing", 5, 0.03, "finishing"), Op("Pack", "packing", 5, 0.02)),
                    (("FAB-COT", 1.2), ("THREAD", 0.01))),
        ProductSpec("POL-02", "Embroidered polo", (Op("Cut", "cutting", 20, 0.06), Op("Sew", "sewing", 15, 0.18, "sewing"),
                                                   Op("Embroider logo", "embroidery", 15, 0.08, "embroidery"),
                                                   Op("Press", "finishing", 5, 0.03, "finishing"), Op("Pack", "packing", 5, 0.02)),
                    (("FAB-COT", 1.4), ("THREAD", 0.02), ("BUTTON", 3))),
        ProductSpec("TRS-03", "Chino trousers", (Op("Cut", "cutting", 20, 0.08), Op("Sew", "sewing", 20, 0.3, "sewing"),
                                                 Op("Press", "finishing", 5, 0.05, "finishing"), Op("Pack", "packing", 5, 0.02)),
                    (("FAB-COT", 1.6), ("THREAD", 0.02), ("BUTTON", 1))),
    ),
    sample_orders=(OrderSpec("AP-7001", "TSH-01", 2000, 3, 4, "UrbanWear"), OrderSpec("AP-7002", "POL-02", 800, 5, 3, "Golf Club"),
                   OrderSpec("AP-7003", "TRS-03", 600, 2, 7, "Office Style"), OrderSpec("AP-7004", "TSH-01", 1500, 4, 5, "Charity Run")),
)

BLANK = IndustryTemplate(Industry.BLANK, "Blank workspace",
                         "Start empty with two default shifts; import your own data.", 0)

TEMPLATES: dict[Industry, IndustryTemplate] = {t.industry: t for t in (FURNITURE, METAL, FOOD, APPAREL, BLANK)}
