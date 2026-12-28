# Course cover pictures

One drawing for each of the four newest courses, shown on the course cards, the course page and the dashboard. Before,
these courses borrowed the icon of their accent colour, so Databases had the Agents icon and Data Science the RAG one.

| Course | Picture | From the course's story |
| --- | --- | --- |
| `data-science` | Jars of dal that rise like a bar chart, the next month dashed, and a decision memo | A made-up grocery chain in Bengaluru |
| `machine-learning` | A loan form going through a decision tree to a yes, the Charminar behind | A made-up lender in Hyderabad |
| `computer-vision` | Grapes from pixels to marked bunches on a packing line, one bad grape found | A made-up grape exporter near Nashik |
| `databases-in-practice` | A homestay and palms on layers of a database, found by a search | A made-up homestay company in Kochi |

**Source and licence:** drawn for Ship AI Academy with the code in `draw.py`. No stock pictures, photos, people, other
companies' logos or fonts are used, so there is nothing to license or credit.

**Colours:** the background is clear, so the course's own gradient shows through and the card looks the same in light
and dark mode. The one gold mark in most of them is the brand's saffron, `#F4A51C`.

## Changing or adding one

1. Draw it in `draw.py` on a 480 x 200 grid. Keep the top left (about 130 x 45) clear for the level label, and what
   matters most around x 200 to 390, which is what a narrow card still shows.
2. Run `python3 brand/course-covers/draw.py apps/web/public/covers`.
3. For a new course, add its slug and a short description to `apps/web/src/lib/lms/course-art.ts`.
