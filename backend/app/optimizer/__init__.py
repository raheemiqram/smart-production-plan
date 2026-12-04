"""Pure, DB-free scheduling engine.

``inputs``     typed snapshot of everything the solver needs
``validation`` data-quality checks that block invalid runs (FR3.2-3.4)
``calendar``   shift/workforce availability timelines
``solver``     Google OR-Tools CP-SAT model (FR4, BR1-BR8)
``kpis``       projected KPI calculation (SRS 5.7)
``scenarios``  what-if transforms applied to a snapshot (SRS 5.6)
"""
