// A made-up Splitwise group export (spec 65), in the layout of a real one.
// Text here and not a .csv file: the repo ignores those, so no real one slips in.

export const SPLITWISE_CSV = `Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example Demo

2026-01-03,חשמל,Electricity,600.00,ILS,400.00,-200.00,-200.00
2026-01-05,Water,Water,300.00,ILS,-100.00,200.00,-100.00
2026-01-07,"סופר, ירקות ""טרי""",Groceries,90.01,ILS,-30.00,60.01,-30.01
2026-01-07,Coffee,Dining out,30.00,ILS,20.00,-10.00,-10.00
2026-01-07,Coffee,Dining out,30.00,ILS,20.00,-10.00,-10.00
2026-01-10,Sofa,Furniture,900.00,ILS,200.00,100.00,-300.00
2026-01-12,Not mine,General,50.00,ILS,0.00,25.00,-25.00
2026-01-20,העברה,General,200.00,ILS,-200.00,200.00,0.00
2026-01-21,Paid for Rona,General,80.00,ILS,80.00,0.00,-80.00

2026-01-31,Total balance, , ,ILS,390.00,365.01,-755.01

`;

/** Two currencies in one file, and settle-ups made with the Settle up button. */
export const SPLITWISE_TRIP_CSV = `Date,Description,Category,Cost,Currency,Dana Test,Omer Sample

2026-02-01,Hotel,Hotel,200.00,CHF,100.00,-100.00
2026-02-02,Dinner,Dining out,80.00,EUR,-40.00,40.00
2026-02-05,Omer S. paid Dana T.,Payment,100.00,CHF,-100.00,100.00

2026-02-28,Total balance, , ,CHF,0.00,0.00
2026-02-28,Total balance, , ,EUR,-40.00,40.00

`;
