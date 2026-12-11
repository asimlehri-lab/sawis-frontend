// Static content for the in-app help chatbot (Phase A of the help-chatbot
// phase plan -- see sawis-handoff-summary.md's dedicated section). This is
// deliberately NOT an AI call: the user types or picks a topic, sees a
// short list of prefilled questions, taps one, and gets a prewritten
// canned answer. No backend, no per-message cost, nothing that can say
// something wrong.
//
// Kept as a plain data file (not a backend model) on purpose for this first
// pass, matching this project's own "keep it simple and cheap first"
// pattern -- content updates ship through the same git/deploy pipeline as
// everything else. Worth revisiting as a backend-driven, admin-editable
// model once someone other than a developer needs to edit this without a
// deploy (see the phase plan's own Phase A.1 note).
//
// `keywords` gives topic search something to match beyond the topic's own
// title (e.g. "PO" and "purchase order" both finding Procurement).
//
// Writing rule for every answer below: name the exact page, then the exact
// button/label text and where on that page it sits, in that order --
// "Go to Procurement, then open the Suppliers tab", not
// just "Click Suppliers". A user reading this while lost on a different
// screen should be able to follow it with zero guessing. Every navigation
// claim here has been checked against the actual component it describes,
// not written from memory -- when the UI changes, re-check the answer
// against the code before touching the wording, so this file doesn't drift
// back into the vague/wrong state it was fixed from (see git history on
// this file for the "How do I see all my suppliers?" example -- it used to
// say the sidebar, and Suppliers has never been a sidebar item).
//
// Updated 6 Oct 2026 to cover the work since 21 Sep: allergens (tagging,
// review screen, print sheet), faceted filters, the Actions tab, count
// schedules, waste targets, scan delivery and PO attachments, staff
// permissions and the password changes. The `fact` bubble ("💡") is where
// the easy-to-miss shortcuts live.

export interface HelpQuestion {
  // Optional stable name so a "More in Help" link can open this exact answer.
  id?: string;
  q: string;
  a: string;
  // Optional "did you know" tip shown as a second bubble under the answer --
  // deliberately used sparingly, only where there's a genuine cross-feature
  // connection worth surfacing (e.g. a shortcut elsewhere in the app), not
  // added to every question just to fill the slot.
  fact?: string;
}

export interface HelpTopic {
  id: string;
  title: string;
  keywords: string[];
  questions: HelpQuestion[];
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "items-recipes",
    title: "Items & Recipes",
    keywords: [
      "item", "items", "recipe", "recipes", "ingredient", "par level",
      "category", "default supplier", "yield", "base unit", "used in",
      "cost target", "cost colour", "green", "orange", "red", "waste target",
    ],
    questions: [
      {
        q: "Why did a dish's cost change, and who changed its recipe?",
        a: "Open the recipe and tap its History tab (managers and admins only). It lists what people changed, with the effect on cost per portion: ingredients added, removed or re-measured, the menu price (with the food cost before and after), the batch yield and other details. Lines marked Automatic are cost moves nobody typed into the recipe: the price an ingredient is costed at went up or down (or you changed its default supplier), or a sub-recipe it uses got cheaper or dearer. The chart at the top shows how cost per portion has stepped over the last 30 days. Entries can't be edited or deleted.",
      },
      {
        id: "recipe-method",
        q: "What is the Method tab on a recipe, and how do I build one?",
        a: "Method is an add-on (included in the Layer and Sky plans) that shows as a tab between Ingredients and Cost & margin. It is a step-by-step guide for making the dish. Managers and admins open the recipe, tap Method and build it: the shelf at the top lists the recipe's ingredients, and you drag an ingredient onto a step (or tap Add ingredient inside the step) and set the amount. Write what the cook does in the box, add an optional timer and photos, then tap Next step. On the last step, tap Finish: add the dish photo to go to the photo of how the dish should look (or Add another step to keep going). If a step uses less than the recipe has, an orange box shows how much is not in any step: tap Use 8 g in total to lower the recipe's amount (the cost updates, and Undo is offered), or put the rest in your steps. Between steps, Add a tip before Step 3 (or Add a tip before finishing) adds a note and picture the cook sees when moving on. Everything saves by itself. Everyone on the team, staff included, can follow the method in Cook view: one step at a time, big text, tick-off ingredients, a timer and photos, with no costs shown.",
        fact: "💡 Amounts you place in a step are parts of the recipe's own ingredient amounts, so cost and allergens never change. If you type more than the recipe has, the recipe's amount on the Ingredients tab is raised to match.",
      },
      {
        q: "Why can't I lower an ingredient's amount on the Ingredients tab?",
        a: "When a recipe has a method (the Method add-on), its steps already use some of each ingredient. SAWIS won't let the recipe's amount drop below what the steps use, because then the steps and the cost would disagree. The message names the amount the steps use. Open the Method tab, lower the amount in the step that uses it (or take the ingredient out of that step), and the recipe's amount can then be lowered on the Ingredients tab.",
      },
      {
        q: "Where is everything on the recipe page?",
        a: "The recipe page is split into tabs. Ingredients has the batch recipe lines and the danger zone. Cost & margin has the batch yield, the menu price, cost per portion and food cost. Allergens shows what the dish contains and may contain, and the print button for the allergen card; an orange dot on that tab means some ingredients' allergens haven't been confirmed yet. Method (only with the Method add-on) is the step-by-step guide for making the dish. History (managers and admins only) shows who changed what and what it did to cost. Staff see the first three tabs, plus Method if your business has it.",
      },
      {
        q: "Where is everything on the item page?",
        a: "The item page is split into tabs. Details has the name, category, VAT, allergens, the recipes that use the item, and the danger zone. Stock has the stock units, par levels, on-hand and the waste target. Suppliers has the linked suppliers and last prices; an orange dot on that tab means no supplier is linked yet. History (managers and admins only) shows who changed what. Tapping + stock unit in Inventory takes you straight to the Stock tab.",
      },
      {
        q: "Who changed an item's price, par level or details, and when?",
        a: "Open the item and tap History (managers and admins only; staff don't see it). It lists every change with who made it and when: price changes with the old and new price and the percentage move, edits to the name, category, VAT, par level, supplier links and allergens, and the stock that came in or went out (deliveries, waste, count adjustments). A price chart at the top shows how the cost has moved, and the filter chips narrow the list to Cost, Stock or Details. Under a supplier price change, a line says how many recipes the move reaches and which dish swings most per portion (from when this was switched on). Entries can't be edited or deleted. History starts from when it was switched on, so older changes aren't listed.",
      },
      {
        q: "How do I add a new item?",
        a: "Go to Items in the sidebar and click + New item, top right. Give it a name, a base unit (like kg or each), and a category, then save.",
        fact: "💡 If you've already imported a supplier's catalogue (Procurement → Suppliers → the supplier → ⇪ Upload price list), open your new item's page afterward — SAWIS automatically checks it against every catalogue you've uploaded and suggests matching suppliers and prices under \"Other suppliers that may stock this.\"",
      },
      {
        q: "What's a par level?",
        a: "The minimum stock you want on hand for an item at a location. When on-hand drops below it, the item shows up in Reorder (End of day → Reorder tab) and in the notification bell's \"Below par\" list. Set or change it from the item's own page — open the item from the Items list, find it in the per-location table, and edit the Par level field directly (it saves as you type).",
      },
      {
        id: "default-supplier",
        q: "How do I set a default supplier for an item?",
        a: "An item needs at least two suppliers already linked to it before you can pick a default — open the item, scroll to its linked-suppliers list, and click Set as default next to the one you want (it only appears once there's more than one). The chosen one gets a ★ default tag. Reorder uses this to suggest who to order from, and costing follows it too: recipes, sales and stock value use the default supplier's price. A cheaper supplier on the same item is still shown, but is not used for costing. If the item has no default (or the default has no price yet), costing uses the cheapest linked price.",
      },
      {
        q: "What does \"resting\" mean on a supplier of an item?",
        a: "When an item has no default supplier, costing uses the cheapest linked price. A supplier that has not delivered, sent a newer price list or had its price confirmed for 90 days (you can change the number in Settings → Catalogue → Supplier prices) is marked resting and left out while another supplier of that item is current, so an old price from a supplier you no longer use does not keep the item's cost too low. Nothing is unlinked or lost: the saved pack size and unit stay. A resting supplier comes back by itself on its next delivery or price list, or when you press Price is still correct next to it. The default supplier never rests. If every supplier is old, the cheapest price is still used so the cost does not drop to nothing, and the item asks you to check the price. Reorder never offers a resting supplier as a cheaper option.",
      },
      {
        q: "Can I bulk-import items or recipes?",
        a: "Yes — an Admin goes to Settings in the sidebar, opens the Import tab and finds the Import recipes & items card. Click ⇩ Download blank template to get one workbook with three tabs: Items, Recipes and Recipe Ingredients, with column headings and drop-down lists but none of your own items, recipes, prices or suppliers in it. Add your rows under each tab, save it, and upload it back in the same card — new items are created first, then the recipes that use them. Want the SAWIS team to do the first load for you? Press Ask SAWIS to set it up in the Your data card just below. Or email support@sawis.ai. This is different from the ⇪ Import supplier list button on the Items page — see \"What's the difference between Import recipes & items and Import supplier list?\" under Settings if that's what you're looking for instead.",
        fact: "💡 Every tab has filter arrows on its header row, so you can search a long catalogue in Excel before editing. The Items tab can also carry allergens (six dropdown columns) and a waste_pct target for brand-new items.",
      },
      {
        q: "How is a recipe's cost worked out?",
        a: "From each ingredient's most recently recorded supplier price, times the recipe's own quantities. Linking a new price only affects costs going forward, never sales already recorded.",
      },
      {
        q: "What's the difference between an Item and a Recipe?",
        a: "An Item is something you buy and hold stock of (a raw ingredient). A Recipe is something you sell, built from a list of Item ingredients plus quantities — its cost is derived from those ingredients.",
      },
      {
        q: "Which recipes use a particular item?",
        a: "Go to Items, open the item, and look at the Used in recipes card — every recipe that uses it is a chip. After 12 chips, click +N more to see the rest.",
        fact: "💡 Click any chip to jump straight to that recipe. You can also go the other way: on Recipes, Filter → Item used lists every recipe that contains an item.",
      },
      {
        q: "Can I have two items with the same name?",
        a: "No. SAWIS keeps one live item per name, ignoring capital letters and extra spaces, so “Milk Syrup” and “milk  syrup” count as the same item. If you try to add or rename an item to a name that is already taken, you get a message saying so; on + New item there is an Open the existing item button. When you create an item from a scanned delivery and the name already exists, SAWIS uses the existing item for that line instead.",
        fact: "💡 Archived items do not count, so you can archive an old item and create a fresh one with the same name. To find unused leftovers, go to Items → Filter → Used in recipes → Not used in any recipe.",
      },
      {
        q: "What do the green, orange and red cost colours mean?",
        a: "A dish's food or drink cost % is compared with your target: green means at or under target, orange means up to 10 points over, and red (“Well over target”) means more than 10 points over. You'll see the colours on recipe pages, in Reports and in the Actions tab's Cost breaching target list.",
      },
      {
        q: "Can one dish have its own cost target?",
        a: "Yes. Open the recipe, go to the Cost & margin tab and type a number in Cost target % (for example 22 for a drink that must stay cheap to make). That dish is then judged against its own target on its page, in the Recipes list filter, in Reports' dish table and in the Cost breaching target list. Leave the box empty and the dish follows the general Food or Drink target from Settings. Sub-recipes have no target because they have no menu price.",
      },
      {
        q: "Where do I see the total cost of a recipe's ingredients?",
        a: "On the recipe's Ingredients tab: under the list of ingredients, the Total cost of ingredients row adds up every line for one full batch, and when the batch makes more than one plate or portion a Cost per plate row beneath it divides that by the yield. A line tagged target cost has no supplier price yet, so it is counted at the item's target cost.",
      },
      {
        q: "How do I change the quantity of an ingredient in a recipe?",
        a: "On the recipe's Ingredients tab click Edit at the end of the line. The quantity becomes a box you can change; click Save to keep it, Cancel to leave it as it was, or Delete to remove the ingredient from the recipe. You do not need to remove it and add it again. When you add a new ingredient, the quantity box goes back to a starting value each time you pick a different item, so the previous item's quantity is not carried over.",
      },
      {
        q: "Does a recipe's cost include overhead?",
        a: "No. The cost on a recipe, in Items and in the cost target is ingredient cost only: what the ingredients cost at the supplier prices you have on file. Rent, staff and energy are not spread over each plate, because what a plate really costs in energy and time varies too much to be accurate. Those costs are covered by your monthly overhead in Settings, which is used for the net margin on End of day and the break-even on Reports.",
      },
      {
        q: "How do I copy a recipe to make a variation?",
        a: "Open the recipe and click Duplicate at the top, beside its name (managers and admins). A copy opens straight away, named like Brown Sugar Latte 2, with the name selected so you can type a new one. It has the same ingredients, sub-recipes, yield, menu price, group, category and cost target, so you only change what differs: edit quantities, add or remove ingredients. The original is not touched. The POS ID and the sales history stay with the original, so add the till code to the copy yourself if it has its own.",
      },
      {
        q: "How do I sell something I buy in as it is, like a lollypop or a can of cola?",
        a: "Open the item and click Sell as a dish (managers and admins). Check the name (use the name your till prints, so End of day sales match it), say how much one sale uses (1 for items counted in each; for items kept in g or ml, type the amount, for example 330 ml), then set the price. You can type the menu price, or a margin % (profit as a share of the price), or a mark-up % (profit as a share of the cost). The pop-up shows the food cost and profit as you type, and one tap uses the price that hits your food cost target, rounded up to the nearest 5p. SAWIS creates a dish with that item as its only ingredient, so stock comes off when it sells, the cost follows the supplier price and allergens carry over. Once an item is sold as a dish the button becomes Open dish. To do many at once, tick items in the Items list (or use the Sold as a dish filter, Not yet) and click Sell as dishes: you get one table with a price per item and an Apply to all that prices them at your target. Recipes → New recipe has the same thing as its third choice.",
      },
      {
        q: "Where do I set my food and drink cost targets?",
        a: "An Admin goes to Settings, opens the Locations tab and finds the Locations card — each location has a Food target and a Drink target (%) next to its currency. Change them, save, and the colours and Cost breaching target list follow. They start at 30%. One dish can have its own target instead: open the recipe, go to Cost & margin and type it in Cost target %.",
      },
    ],
  },
  {
    id: "allergens",
    title: "Allergens",
    keywords: [
      "allergen", "allergens", "allergy", "allergies", "gluten", "milk", "nuts", "sulphites",
      "may contain", "contains", "confirm", "review allergens", "print sheet",
      "allergen card", "unchecked", "dagger", "cross-contact", "word list",
    ],
    questions: [
      {
        id: "item-allergens",
        q: "How do I set an item's allergens?",
        a: "Go to Items, open the item and find the Allergens card. Under Contains, tap each allergen the item has; under May contain, tap anything it might pick up (a shared fryer, a “may contain nuts” label). Then press Confirm allergens — nothing is saved until you do. If the item has none, press Confirm: no allergens so it counts as checked. Admins, Managers and Finance can change allergens; Staff can read them.",
        fact: "💡 Items can also be tagged in bulk: the Items tab of the Excel import template has six allergen dropdown columns (allergen_1 to allergen_6). Fill them on a new row, or ask SAWIS to change existing items in bulk for you, and the item's tags are replaced and marked reviewed. Rows you leave alone change nothing.",
      },
      {
        q: "What do “Not reviewed yet”, “Suggested automatically” and “Confirmed” mean?",
        a: "Not reviewed yet: nobody has looked at the item, so SAWIS treats its allergens as unknown — never as allergen-free. Suggested automatically: SAWIS added or proposed tags from the item's name and it is waiting for a person to check. Confirmed: a person checked it and pressed Confirm; a confirmed item with no tags means “reviewed, no allergens”.",
      },
      {
        q: "What's the difference between Contains and May contain?",
        a: "Contains means an ingredient has the allergen in it. May contain is a cross-contact risk — the allergen isn't an ingredient but could be present, like a shared fryer. If an allergen is both, it shows as Contains. For a whole dish, a manager can add the kitchen's own cross-contact on the recipe page under “Kitchen cross-contact for this recipe (May contain)”. On paper the two are written out in words, never told apart by colour alone.",
      },
      {
        q: "How do I review lots of items quickly?",
        a: "Go to Items and click ⚠ Review allergens (the number is how many still need checking), or open the Actions tab and press Review items on the Allergen review tile. The To check tab lists the items used in the most recipes first, in one list; the chips above it (All, Ready to confirm, SAWIS suggests, Nothing found) narrow it down. Where SAWIS found tags from the name you get a Looks right button — one tap if they're correct, or Edit to change them. Where SAWIS suggests an allergen it isn't sure of, the row says SAWIS suggests with a short Why line, and offers Add … & confirm, No allergens or Edit. Names with nothing found stay on their own: tick the ones that genuinely have no allergens and confirm them from the bar at the bottom. The By dish tab lets you pick a dish and confirm all of its ingredients together.",
        fact: "💡 Easy to miss: shift-click a second tick box to tick everything in between, and the dark bar at the bottom of the screen only appears once you've ticked something.",
      },
      {
        q: "Can I handle similar items together?",
        a: "Yes. Choose the Nothing found chip, type a word in the search box (for example “syrup”), then click Select all shown. In the dark bar at the bottom press Add allergen…, choose Contains or May contain, pick the allergens and press Add and confirm N — every ticked item is tagged and confirmed in one go. Clear unticks everything. There is deliberately no select-all for these without a search: a name SAWIS couldn't read isn't proof the item is allergen-free.",
        fact: "💡 If you change your search after ticking, the bar tells you how many ticked items are now hidden, so you never confirm rows you can't see.",
      },
      {
        q: "How does SAWIS suggest allergens from item names?",
        a: "It reads the item name against a word list in English and German — “Whole milk” gets Milk, “Soy sauce” gets Soybeans plus a suggestion to check for gluten — and it ignores look-alikes such as coconut milk. It only ever adds; it never changes an item a person has confirmed, and it can't see the product label, so always check against the supplier's label. Each suggestion on the item page says why, with Add or Dismiss (Keep or Remove if it was already added); a dismissed suggestion stays dismissed until the item is renamed. It runs when you create or rename an item and on new import rows. If your package includes the allergen suggestions add-on, names the word list could not settle are also looked at by SAWIS in the background, which suggests allergens with a short reason. These suggestions are marked SAWIS suggests (or SAWIS is not sure), nothing is added until you accept them, and a vague name such as Sauce base gets no suggestion at all. Only the item name is looked at, never prices, suppliers or people.",
        fact: "💡 To run it over every item at once, open the Actions tab and press Suggest from item names on the Allergen review tile, or Check names again on the review screen — the button only shows while some items haven't been looked at yet.",
      },
      {
        q: "How do I see only items with allergens, or only ones not checked yet?",
        a: "On Items or Recipes click Filter, choose Allergen status and tick Contains allergens, May contain only, No allergens (confirmed) or Not checked yet. “No allergens (confirmed)” and “Not checked yet” are kept apart on purpose. To look for one allergen use the Allergens parameter, and on Items, Allergen review → Needs checking shows what still needs a decision.",
      },
      {
        q: "Why does a recipe say some ingredients haven't been checked?",
        a: "A recipe's allergens are worked out from its ingredients, sub-recipes included. If any ingredient hasn't been confirmed, the recipe page warns that the list may be incomplete — it is not an all-clear — and printed sheets mark that recipe with a †. Confirm those ingredients (the By dish tab on Review allergens is the quickest way) and the warning goes away.",
      },
      {
        q: "How do I archive or delete a recipe I no longer make?",
        a: "Open the recipe and scroll to the Danger zone. Archive hides it from End of day, allergen review, the Print sheet and the import template, keeps its sales history, and can be undone with Unarchive. Archived recipes still show in the Recipes list with an Archived badge; use Filter → Status → Active to hide them. Delete permanently only works when the recipe has no sales recorded and is not used inside another recipe; otherwise archive it. A sub-recipe that other recipes still use can't be archived until it is taken out of them.",
      },
      {
        q: "How do I create a sub-recipe while building a dish?",
        a: "In the purple Add a sub-recipe box on the recipe page, click + New sub-recipe. The New recipe box opens with A sub-recipe already chosen — give it a name and batch size and create it. You land on the new sub-recipe to add its ingredients; when you are done, use the Back to (dish name) link at the top left, where the sub-recipe is ready to add.",
      },
      {
        q: "What can I put on the Print sheet?",
        a: "Go to Recipes and click 🖨 Print sheet. Choose What to print (Allergens, Ingredients and quantities, or both), Which recipes (everything, or what's showing now) and Which kind (dishes, sub-recipes only, or both). With Allergens ticked you can also print only recipes that have chosen allergens, and decide whether to include May contain and recipes with none. The line under the options says how many recipes will print. Costs and prices never print, so anyone, including Staff, can use it.",
        fact: "💡 Filter the Recipes list first (for example Allergens → Milk), then open Print sheet and keep “What is showing now” to print just that group.",
      },
      {
        q: "How do I print one dish's allergens?",
        a: "Open the recipe and click 🖨 Print allergen card — a large, easy-to-read card for that dish alone, with its Contains and May contain lists.",
      },
    ],
  },
  {
    id: "filters",
    title: "Filters & search",
    keywords: ["filter", "filters", "search", "narrow", "chips", "parameter", "find"],
    questions: [
      {
        q: "How do I filter a list?",
        a: "On Items, Recipes, Inventory → Live stock and Procurement, click Filter next to the list's search box. Pick a parameter (for example Category or Supplier), then tick the values you want — use the search box inside it if the list is long. Each active filter appears as a small chip beside the Filter button.",
        fact: "💡 Click a chip's name to jump straight back to that filter's values; click its × to clear just that one.",
      },
      {
        q: "What can I filter by?",
        a: "Items: Category, Supplier, Allergens, Allergen status, Status (Active or Archived — archived items show by default with an Archived badge; pick Active to hide them), Allergen review and Used in recipes (pick “Not used in any recipe” to find leftover or duplicate items) and Sold as a dish (pick “Not yet” to find bought-in items that still need a menu price). Recipes: Category, Item used, Food or drink, Status (Active or Archived), Cost vs target (On target, Over target, Well over target), Allergens and Allergen status. Live stock: Status (Below par or OK) and Category. Procurement: Supplier, Location and Item. Dish vs Sub-recipe, Department and PO status keep their own tabs above the list.",
      },
      {
        q: "How do several filters combine?",
        a: "Different parameters narrow the list — Category = Dairy and Supplier = Fresh Co shows only dairy from Fresh Co. Several values inside one parameter widen it — Category = Dairy or Bakery shows both.",
      },
    ],
  },
  {
    id: "actions",
    title: "Actions tab",
    keywords: [
      "actions", "tasks", "needs attention", "to do", "latest updates", "feed", "news",
      "tiles", "live", "overview", "cost breaching", "what needs doing",
    ],
    questions: [
      {
        q: "What's on the Actions tab?",
        a: "Go to End of day → Actions. Managers, Finance and Admins see a live Needs attention block, a Latest updates feed and a Cost breaching target list. Staff see only what's theirs: counts assigned to them, upcoming inventory checks and a waste-log reminder. Nothing needs dismissing by hand — an item drops off the moment the number behind it is fixed. It used to be called Tasks.",
      },
      {
        q: "What do the Needs attention tiles do?",
        a: "There are four, refreshed about every minute. Deliveries lists upcoming and overdue purchase orders — click a line to open the PO. Below par counts items to reorder — click it to go to the Reorder tab. Allergen review counts items waiting for a person to confirm their allergens. Inventory checks shows each scheduled section as checked, in progress, due soon or overdue, with who it's assigned to — click a line to go to Inventory.",
        fact: "💡 The Allergen review tile has Review items to open the review screen, and Suggest from item names to run the word list over everything.",
      },
      {
        q: "What's the Latest updates feed?",
        a: "A seven-day news feed under the tiles of what changed: waste logged, and items and recipes created or edited. Use the All, Waste, Items and Recipes chips to narrow it, click a row to open that item, recipe or the Waste log, and Show N more to see older entries. Under each item or recipe row, View history opens its History tab to show exactly what changed, who changed it and what it did to cost. Several edits to one item on the same day collapse into one row here (History keeps every one). Bulk imports aren't listed.",
      },
      {
        q: "What does Cost breaching target show?",
        a: "Dishes whose food or drink cost % is over target, worst first, each with a gauge in the green, orange or red cost colours. Click one to open its recipe. Targets are set per location in Settings → Locations.",
      },
    ],
  },
  {
    id: "suppliers",
    title: "Suppliers",
    keywords: [
      "supplier", "suppliers", "archive", "contact", "delivery day",
      "min order", "minimum order", "catalogue", "catalog", "price list",
      "import supplier list", "upload price list", "recommended", "suggested", "match", "matching",
    ],
    questions: [
      {
        q: "How do I see all my suppliers?",
        a: "Suppliers isn't its own item in the sidebar — it lives inside Procurement. Click Procurement in the sidebar, then the Suppliers tab next to Orders. That opens a searchable list of every supplier you have, with their open orders and their price list: how much of an uploaded list is linked to your items, or how many prices have been remembered from your deliveries.",
      },
      {
        id: "price-list-format",
        q: "What format should a supplier price list be in?",
        a: "Add an optional fourth column when the supplier's unit differs from the unit you use the item in. It is how many of your item's own unit one of theirs contains. For example \"Syrup, kg, 12.00, 1000\" is a kg-priced syrup you use in grams. Leave it blank when the units already match. A header row is fine in CSV or Excel. A file that follows this layout is used as it is. A supplier's own Excel or CSV in any other layout (extra columns, a different order, a title above the header, prices written as text) and a PDF are read by SAWIS instead: SAWIS opens a Check the price list window and nothing is stored until you check it.",
      },
      {
        id: "price-list-template",
        q: "Is there a template for a supplier's price list?",
        a: "Yes. In the upload window press Download the template, or go to Settings → Import and use the Supplier price list template card. It is a blank Excel file with four columns: Product, Unit, Price and an optional Pack size, and a second sheet with examples. Fill in one product per row from row 2 and upload it from the supplier's page. A supplier's own spreadsheet that does not follow this layout is read by SAWIS and checked by you before it is stored.",
      },
      {
        q: "How do I upload a supplier's price list?",
        a: "Open Procurement, click the Suppliers tab, click the supplier, and press ⇪ Upload price list at the top right (it is there on every tab of the supplier). The New supplier window also has an optional Price list section: choose their file there and it is uploaded as the supplier is created, then their Price list tab opens. Choose their CSV or Excel product list, one product per row: name, unit, price. SAWIS stores every line on that supplier's Price list tab; nothing on your items changes yet, and you link each line to one of your items there. SAWIS also matches each line against your existing item names. To see what it found, open any item's page and scroll to \"Other suppliers that may stock this\" — each match shows a confidence %, the supplier's own line text, and their price. Nothing is linked automatically: you review each suggestion and click Link yourself, which is also what records that supplier's price against the item.",
        fact: "💡 This isn't a one-time match at upload — a catalogue you import today keeps working for items you add next month too, since the matching runs whenever you open an item's page, not just once at import time.",
      },
      {
        q: "Can I upload a supplier's price list as a PDF, or an Excel in the supplier's own layout?",
        a: "Yes, if price list reading is switched on for your account. In the Upload price list window (or the Price list section of New supplier), choose the PDF. An Excel or CSV that does not follow the SAWIS template is read the same way (a file that does follow it is used as it is, without being read); SAWIS reads every sheet, so keep only the price list in the file. SAWIS reads it, which can take up to a minute, then opens a Check the price list window with every product it found: the name, the unit the price is for (for example case (6 x 3 kg)), and the price before VAT. Change anything that is wrong, press Skip on lines you do not want, and press Use products. They are then stored on the supplier's Price list tab exactly like an Excel upload. SAWIS can misread a line, so compare with the original file before you press Use. If the list is in a different currency from your locations, SAWIS warns you and does not convert the prices.",
      },
      {
        q: "Where can I see a supplier's uploaded price list and link its lines to my items?",
        a: "Open the supplier (Procurement → Suppliers tab, or click the supplier name on a purchase order) and go to the Price list tab. It lists every line from their uploaded list with the list price in their own unit, the date that line was last updated (in orange when it has not been in an upload for over 60 days), the item of yours it is linked to, and what you were last invoiced for that item. A line with no item shows Not linked: click Link to item, pick your item, and if the supplier sells it in a carton or case, enter how many of your unit it holds (for example 1 ctn holds 100 ea). SAWIS shows the sum in plain words, then sets that item's cost from this supplier. Change moves a line to a different item and Unlink removes the link. The filters above the table show All, Linked, Not linked or Older than 60 days. The ⇪ Upload price list button at the top right of the supplier uploads a new list; lines already there are refreshed rather than duplicated. On a purchase order, View price list opens this tab for that supplier. You do not need an uploaded list for this tab to be useful: every item you have received from the supplier appears with a From deliveries tag, showing the price you last paid (in the unit it was invoiced in) and the day that delivery was received. Those prices change only when you receive the next delivery, so correct a price on the delivery itself when you receive it. A supplier with no uploaded list simply shows these items.",
        fact: "💡 An orange arrow beside Last invoiced means the delivery was charged at a different price from the list price, which is a quick way to spot a supplier whose invoices and price list disagree.",
      },
      {
        id: "price-list-kept",
        q: "What does SAWIS keep when I upload a supplier's price list?",
        a: "Each line keeps its name, unit, price and pack size, plus the supplier's article number, the pack as printed (6 x 3 kg), the VAT rate and the category when the list shows them (a PDF or an Excel read by SAWIS does; the template has no such columns). SAWIS also keeps a history of what each line's list said, added whenever the price, unit or pack size changes, so you can see how a supplier's prices moved. Each upload is recorded with who made it, when, how it was read and how many lines it held, and the original file is stored with it. None of this changes how an item is costed. On the supplier's Details tab you can add where they are and what they supply, and on Settings → Locations where each venue is; all optional, and kept so suppliers can be matched and found by area later.",
      },
      {
        id: "price-check",
        q: "What is a Price check and why does a price list line need my decision?",
        a: "When a price list is uploaded, SAWIS never lets it quietly change how a supplier's unit converts to your item's unit (for example a case that holds 12,000 ml becoming a bottle), or move a price by 50% or more, on a line that is already linked to an item. That would change the item's cost, recipe costs and stock value without anyone noticing. Instead the line is held with a ⚑ Price check flag: your current unit and price stay in use and nothing else changes. Managers and admins decide, on the review window when the upload is stored, on the supplier's Price list tab (filter Price check), from End of day → Actions → Price check, or when creating or receiving an order from that supplier. Keep current: case · €65.00 leaves everything as it is. Use new list: bottle · €7.80 applies the new unit and price, and if the pack size is not known you type how many of your unit it holds. You can change your mind later: a held line stays flagged until someone decides, and Decide later leaves it flagged. Staff see the flag but only a manager or admin can decide. Lines that are not linked to an item, and ordinary price moves under 50% with the same unit, are updated as before.",
        fact: "💡 Receiving a delivery still records the price you confirm on the invoice. A Price check on a line only asks which unit and price the supplier's list should be kept at.",
      },
      {
        q: "How do I add a new supplier?",
        a: "From the Suppliers list (Procurement → Suppliers tab), click + New supplier. Only the name is required — email, phone, delivery day, minimum order value and notes are all optional and can be filled in later.",
        fact: "💡 Two shortcuts worth knowing: if you're logging a delivery invoice, Scan receipt has its own + New supplier right on the scan screen, so you never have to leave that flow. And if you'd rather not add suppliers one at a time at all, upload their whole product list instead: open the supplier and press ⇪ Upload price list — SAWIS matches it against your items in the background.",
      },
      {
        q: "Can I delete a supplier?",
        a: "No — suppliers can only be archived, not deleted, so your order history always stays intact. Archiving hides a supplier from new-order pickers without touching anything already recorded against it.",
      },
      {
        q: "How do I archive a supplier I no longer use?",
        a: "Open the supplier's page (Procurement → Suppliers tab, then click their name) and scroll down to the Archive card near the bottom — click Archive supplier there. It's its own card, separate from Contact & terms further up the page.",
      },
      {
        q: "What does a supplier's delivery day do?",
        a: "If you set one, it shows as a marker on the delivery calendar every week on that weekday, as a reminder — it doesn't create or link to any specific order.",
      },
      {
        q: "What happens if an order is below the supplier's minimum?",
        a: "Set the supplier's Minimum order value on the supplier's Contact & terms card. When a draft order is under it, a yellow note shows how far short it is, with a Suggest items button. By default you can still send it: pressing Mark as Sent asks Add items or Send anyway. If you turn on Don't allow sending an order below the minimum for that supplier, the order can't be sent until it reaches the minimum.",
      },
      {
        q: "Where do I update a supplier's phone number or notes?",
        a: "Open the supplier from the Suppliers list (Procurement → Suppliers tab) and edit the Contact & terms card directly — phone, email, delivery day, minimum order value and notes are all there, and changes save as you go (no separate Save button).",
      },
    ],
  },
  {
    id: "procurement",
    title: "Purchase orders",
    keywords: [
      "po", "purchase order", "purchase orders", "procurement", "order",
      "draft", "receive", "invoice",
    ],
    questions: [
      {
        q: "How do I create a purchase order?",
        a: "Go to Procurement in the sidebar and click + New purchase order, top right. Pick a supplier and add lines for the items you're ordering — it starts as a draft, and stays one until you click Mark as Sent.",
      },
      {
        q: "How do I see one location, or all of them, on End of day and Reports?",
        a: "Both pages have a row of location tabs across the top, with the venue name on each. Click a name to see only that location; the page starts on the first one. Managers and admins also get an All tab at the left that adds up every location. Food cost % on All is total ingredient cost divided by total sales, so a busy location counts for more, and a By location table underneath shows each venue side by side with On target or Over target against its own target. If your locations use different currencies, All shows one block per currency (for example Euro locations, then Pound locations) and never adds them together. With a single location you just see its name. Importing or scanning sales, Actions, Reorder and the Menu map profit chart work one location at a time, so on All they ask you to pick a location; with mixed currencies the Menu map under All shows units sold only. Export CSV and Download PDF are available when one location is on screen.",
      },
      {
        q: "How do I set my monthly overhead, and what is the break-even?",
        a: "An Admin goes to Settings → Locations and fills in the Monthly overhead lines for each location: rent, labour or staff, utilities and other fixed costs, each as a monthly amount. The total is added up for you. A yearly cost, such as insurance, goes in as the yearly amount divided by 12. On Reports → Overview the Break-even card then shows how much you need to sell each month to cover that overhead at your gross profit (what is left of sales after ingredient cost), and sets it beside what you have sold in the period on screen. It needs some sales in the period to work out the margin. If a month looks short, check whether any ingredient costs are missing, as that makes the real amount needed higher.",
      },
      {
        q: "What does a printed or emailed purchase order show?",
        a: "Each line shows the item, the quantity, the unit it is ordered in with what one holds (for example bag (25 kg)), the price for one of that unit, and the line total before VAT. Under the lines you get the total before and after VAT. The email lists the same figures line by line, with the PO number first.",
      },
      {
        q: "How do I get a purchases report for my accountant?",
        a: "Click Procurement, then Purchases report at the top of the Orders tab (admins, managers and finance). Pick the months it should cover: This month, Last month, This quarter, This year, or Custom for any From and To month, even across years. You can narrow it to one location or supplier, and to some VAT rates: under VAT rate click a rate (20%, 10% and so on, whatever your orders used) to see only that rate, and more to add them; Other holds 0% and lines with no rate set (marked with a warning). The totals, the CSV, the invoice photos and the printout then cover just those lines, and an order with lines at several rates is split by line. Show, next to it, switches between the Summary and Lines by VAT rate, which lists every purchased line under its rate with a subtotal for the accountant. The report counts only orders marked Received, by the day they were received, at the quantities and prices on the invoice, and shows total ex VAT, VAT and total incl. VAT, broken down by VAT rate and by supplier, with every order listed (click one to open it). A strip at the top warns about orders with no supplier invoice number, lines with no VAT rate (counted as 0%) and orders with no invoice photo, and you can click it to see just those orders. If you have locations in different currencies, each currency gets its own totals. Use Print or save as PDF for a page to hand over (totals by default, or with the lines under each VAT rate, one rate per page if you like), Download CSV for a spreadsheet (one row per order, one row per line, or one row per line grouped by VAT rate with a subtotal for each), or Invoice photos to download the photographed invoices as ZIP files. A big period is split into parts (Part 1 of 3 and so on) so each download stays quick; each ZIP lists its files in an index.csv. The printed sheet and the CSV carry your VAT registration number when one is saved: an admin types it for each location in Settings → Locations, in the VAT registration number box (a branch in another country can have its own). You are asked for your password before anything is downloaded or printed.",
      },
      {
        q: "How do I mark a PO as received?",
        a: "Open the PO from Procurement and click Receive delivery (it needs to already be Sent first — until then the button reads Mark as Sent). A Receive delivery pop-up opens where each line shows the unit you ordered in (for example L) under Received in; if the supplier delivered it in another unit, such as ml or a carton, pick that unit and SAWIS converts the quantity and price for you. You can also set the date it arrived (Received on, today unless you change it, never a future date) and type the supplier's invoice number, check the delivery against a photo (see Scan delivery below), and amend what actually arrived. Confirming records the stock coming in and, if a price differs from what's on file, updates that supplier's price for the item.",
      },
      {
        q: "Can I delete a purchase order?",
        a: "Only if it's still a draft, and only an Admin can do it — once a PO is sent or received, it's a real record and stays for the audit trail.",
      },
      {
        q: "How do I scan a receipt to create a PO?",
        a: "From Procurement, click 📷 Scan receipt (top right of the Orders tab — managers and above), take or choose a photo of the invoice, and review the matched items and quantities before confirming — nothing is saved until you confirm. Each row has an Invoiced in menu: the unit the supplier already uses for that item is chosen for you, and you can switch it (or add a new pack size) if the invoice says carton, case or kg. On each row Qty sits beside Invoiced in, and Unit price beside VAT %. If your business has only one location it is filled in for you, so there is nothing to pick. A Received on date (today by default, with a shortcut to use the invoice date) is recorded as the day the stock came in.",
        fact: "💡 If the invoice matches a purchase order you've already got open with that supplier, SAWIS spots it and offers to receive against that existing PO instead of creating a duplicate one.",
      },
      {
        q: "The invoice lists pieces and cartons — how does the scan show them?",
        a: "Some suppliers, such as Pan Asia, print the number of pieces in one column, the number of cartons in another, and price each piece. The scan row then opens as cartons: for example 3 ctn at 23.70 for a cheesecake carton of 30, rather than 90 pieces at 0.79. The row says what the invoice lists (90 pkg in 3 cartons, 30 in each) and has a link, Show as 90 pkg at 0.79, to switch to pieces; the line total is the same either way. When you confirm, a ctn unit with that exact size is added to the item, so counts and later orders can use it. If the item already has a ctn of a different size, or the line has no printed piece unit, the row stays in pieces. Changing the quantity, unit or price yourself removes the note.",
      },
      {
        q: "The scan changed a quantity — why?",
        a: "Some invoices have a cartons column next to the quantity column and the scan can read the wrong one. The invoice also prints each line's total, so when quantity × price is nowhere near that total and the total divided by the price is a whole number, SAWIS uses that number and marks the row with what it changed and what it first read. A line that already adds up is never touched. You can overtype the quantity at any time.",
      },
      {
        q: "The scan picked my own business as the supplier — how do I fix it?",
        a: "Suppliers print your business name on their invoices too. In the Scan receipt screen click \"… is our own business, not the supplier\" under the notes; that name is then ignored on every later scan, and the supplier is looked for in the other details printed on the invoice (VAT number, email, website, phone). Add the supplier's VAT number on its page to make this more reliable. Settings → Names on your invoices lists the saved names and lets you remove one. Open \"What the scan read\" in the Scan receipt screen to see everything the scan picked up from the photo.",
      },
      {
        q: "Why is the unit price showing as 0.00 when I add a line?",
        a: "That means there's no price on file yet for that item with this supplier — link one from the item's page, or type the price in manually on this line.",
      },
      {
        q: "What does \"SAWIS suggests\" mean next to a name I have to match?",
        a: "When you scan a receipt or count sheet, import till (POS) sales or open Square's Items to match, SAWIS first uses what you already matched before and its own name rules. For names that are still unmatched, SAWIS looks at the name and your own list of items (or dishes) and suggests one, shown as a \"SAWIS suggests\" chip next to \"Did you mean\". \"SAWIS is not sure\" means a weaker guess. Tapping the chip only fills the picker, exactly like the other chips; you still check it and confirm, and the match is remembered so that name is not sent again. It does not match anything by itself, and it will not treat a different size (330 ml and 500 ml, large and small) as the same. Only the names are sent, never prices or supplier details. Each business has a monthly allowance (500 names to start with); after that the chips stop and \"Did you mean\" carries on as before. If you see no chip, this is not switched on for your server yet or nothing close was found.",
      },
      {
        q: "I only know the line total (for example from an online order or a receipt). Do I have to work out the unit price?",
        a: "No. Under the price box click \"Know the line total instead? Type it\" and type the total you paid. SAWIS divides it by the quantity and fills in the unit price for you, to six decimal places, and shows the price per g and per kg (or per ml and per litre) underneath. Type in either box and the other follows; whichever you typed last is the one that stays put, so if you change the quantity afterwards a typed total stays the same and the unit price moves. If the total already includes VAT, tick \"The total includes VAT\" and set the VAT % so SAWIS can take the VAT off first. It works the same way on Edit line, Add line and the price in Receive delivery.",
      },
      {
        q: "Can I order in a different unit than the item's base unit?",
        a: "Yes — on the line you're adding, use the Order in menu under the item. It lists the units this item already has: its base unit, any packs saved on it (such as carton or bag) and, for things weighed or poured, kg or L. If this supplier usually sells it in one of them, that one is already chosen and the price is filled in for it. If the pack you need isn't listed, choose + Add a pack size, give it a name and say what it holds in whichever unit suits you: 1.5 L, 2 kg, or even 12 of a bottle you already saved. SAWIS does the sum (for example 1 carton = 12 bottle = 18,000 ml) and shows it before you save. It is saved on the item, so it is also there when you count stock and on the next order. If you saved a pack with the wrong size (say 25 instead of 30), open the item, go to the Stock tab and change the number in its Stock units row; it saves when you click away.",
      },
      {
        q: "How do I check a delivery against the order using a photo?",
        a: "Open the sent PO and click Receive delivery to open the pop-up. Under Scan delivery (optional) tap 📷 Take photo or 🖼 Choose photo. SAWIS compares the photo with this order's lines only and flags each one: ✓ matches, ⚠ differs (the received fields are tinted so the difference stands out) or not in photo. Anything on the photo that isn't on the order is listed in a banner. It only pre-fills and flags — you amend by hand and confirm as usual.",
      },
      {
        q: "Where are receipt photos and invoices kept?",
        a: "Every PO page has an Attachments card above Order lines. Photos from Scan receipt and Scan delivery are saved there automatically once the PO is marked received. Use + Attach a file to add anything else, such as a supplier's PDF invoice. Open shows the file in a new tab; Remove is for Admins only.",
        fact: "💡 Keeping the receipt, delivery photo and invoice on the PO means the whole paper trail is in one place when your accountant asks for it.",
      },
      {
        q: "What does “Qty received (in Pkg)” and the bold total mean?",
        a: "When a supplier sells in a different pack from your item's base unit (say 1 Pkg = 40 ea), the Qty and price labels switch to “in Pkg” and a bold total underneath shows the converted amount (for example 2 Pkg → 80 ea), so you can see the real quantity while you type. If the pack size isn't known yet, that total turns amber until you pick the pack in the Order in menu or add it with + Add a pack size.",
      },
      {
        q: "Who can place orders, and who can receive them?",
        a: "Creating and editing purchase orders, Suppliers and Scan receipt are for Admins, Managers and Finance. Staff can open a PO read-only and, once it has been sent, receive it — including Scan delivery and attaching files.",
      },
    ],
  },
  {
    id: "inventory",
    title: "Inventory",
    keywords: [
      "inventory", "stock", "count", "live stock", "count sheet",
      "on hand", "stocktake", "sections", "department",
    ],
    questions: [
      {
        q: "How do I see current stock levels?",
        a: "Go to Inventory in the sidebar — it opens on the Live stock tab, showing on-hand quantities by department, calculated from every stock movement recorded so far. Click an item to see how it moved over a day, a week (the 7 days ending on the date you pick) or a month: opening stock, purchases received (each delivery listed with its date and supplier, and in the supplier's own unit when it was invoiced differently, e.g. “2 carton (= 48 tin)”), sales (one line), waste (its own line), count adjustments, and closing stock, with unit cost and cost, plus a day-by-day table underneath. Click a day in that table to see just that day. A stock count that finds less than expected and is tagged Spoilage, Breakage, Theft or Over-portioning counts as waste, so it appears under Waste (with a note that it was found at a count); other count differences stay under Count adjustments. The column headings (Item, Department, On hand, Par, Status, Value) stay in view as you scroll, and clicking one sorts the list by it: click again to reverse the order and a third time to clear it, for example Value to find the biggest or most negative stock first. On hand sorts by the number, so items in different units (L, ml, ea) are compared by their figures only. Live stock does not show sections; those are only used when counting. (The other two tabs on that page are Count sheets and Manage sections.)",
      },
      {
        q: "How do I do a stock count?",
        a: "Go to Inventory, then click the Count sheets tab — print a sheet, count physically, then enter or scan the results back in.",
      },
      {
        q: "What is a stock unit, and how do I count in bags or boxes?",
        a: "A stock unit is a way an item sits on your shelf besides its base unit — for example a bag that holds 1000 g, or a case of 24. Open the item and add them in the Stock units box inside Stock by department with + Add a stock unit: it suggests common names for the item (bag, box, case), and you give the size in whichever unit suits you, such as 2 kg or 1.5 L, and see the sum before you save; an item can have several (a sack in dry storage, a tub at the counter). To rename one, change its size or remove it, click Edit beside it. Then go to Inventory → Manage sections, edit a section, tick the item and pick the unit that section counts it in (an item in two sections can use a different unit in each). On the count sheet the item shows one box in that unit, so you type 5 for five bags. If part of a bag, tin or carton is open, tap the + beside the box to add another line, pick its unit (grams, cans or another of the item's units) and type that number. A grey line under the row adds it up, for example 5 bag + 250 g = 5,250 g. Everything is still saved as one total in the base unit, so costs, recipes and history do not change. If a section has no unit chosen it counts in the base unit, and + is still there when the item has other units. On the item page, the Suppliers & last prices section has a Sold as menu per supplier so you can say which of the stock units that supplier sells it in. Managers and admins can add and choose stock units; staff can use them when counting.",
      },
      {
        q: "What is the target cost on an item?",
        a: "It is the price you expect to pay for one unit of the item (for example 3.00 per kg), so a new item can be costed before you have a supplier. Type it in the New item form, or later on the item's Suppliers tab in the Target cost box, and click Save. Until a supplier price is recorded, recipes and sales cost the item at the target, and a recipe line using it shows a small target cost tag. As soon as a price arrives from a supplier price list, an order, an invoice scan or a delivery, that supplier price is used instead and the target stays as your reference: the box tells you how far the supplier price is above or below it. Changing the target moves recipe costs only while no supplier has a price.",
      },
      {
        q: "I uploaded a supplier price list but the item still shows the old price",
        a: "Importing a list updates the price on an item only when the list line is the one the item was linked from, and a changed unit or a price jump of 50% or more is held as a Price check until a manager or admin decides. If the line is spelled differently (Brown suger instead of Brown Sugar), it is stored as a separate line. Open the item and go to the Suppliers tab: when that supplier's list holds a newer line that looks like the same product at a different price, a note appears under the supplier saying so. Click Use this price to take it; the item is then tied to that line, so later uploads update it on their own.",
      },
      {
        q: "I saved the wrong pack size — how do I change it?",
        a: "Open the item and go to the Stock tab (one tab along from Suppliers). The Stock units box lists every pack the item has, such as 1 Pkg = 25 ea. Click Edit beside the pack, change its name or the number of base units it holds (30, say), then click Save. Delete in the same row removes the pack, and Cancel leaves it as it was. The Sold as menu on the Suppliers tab shows the new size straight away. Orders and invoices you have already saved keep the figures they were saved with, but any section that counts the item in that pack will use the new size from now on. Only managers and admins can edit stock units.",
      },
      {
        q: "Can one item be kept in more than one section?",
        a: "Yes — for example Rice on the counter table and in back storage. Go to Inventory → Manage sections, edit a section and tick the item; ticking it in a second section adds it there without removing it from the first (each row shows which other sections it is also in). Each section can count the item in its own unit, and you can set Most that fits — the most of that item the section holds, typed in the unit that section counts in (for example 2 tubs, with the base-unit amount shown underneath); leave it blank for no limit. A count above it only shows a warning, it never blocks. The item's total on hand is the latest count of each of its sections added together: when you count one section, the sheet shows what the system expects there (the total less what the other sections last counted, with their dates). If another section has never been counted, the sheet says so — your count is saved, and the total only adjusts once that section has been counted too. Live stock shows one total per department and does not split by section.",
      },
      {
        q: "Can I scan a filled-in count sheet instead of typing it in?",
        a: "Yes — from Inventory → Count sheets, print the sheet, fill it in by hand, then use \"Scan filled sheet\" to photograph it. Review the read-back numbers before submitting.",
      },
      {
        q: "How do I print a stock report?",
        a: "From Inventory → Live stock, click 🖨 Print stock report for a per-department sheet with totals, below-par items, and the last count date.",
      },
      {
        q: "Why does a below-par item still show up after I've received stock?",
        a: "Check the stock was received against the right location and department — the below-par comparison is worked out per item/location/department, not just per item overall.",
      },
      {
        q: "How do I schedule regular counts for a section?",
        a: "Go to Inventory → Manage sections (managers and above), click Edit section on a section — or + New section — and under Count schedule choose Weekly or Monthly, then set Next due. The section's card shows its schedule, and it appears under Inventory checks on the Actions tab with its assignee.",
      },
      {
        q: "What do the labels on the Count sheets cards mean?",
        a: "On Inventory → Count sheets each section is a card — click anywhere on it to open its sheet. The badge shows To do, In progress or Complete, and a scheduled section also shows Due 8 Oct, Overdue since 1 Oct (the card turns warning-coloured) or Next check 15 Oct once it's done. A scheduled section turns green when its count is submitted and goes back to due on its own when the next due date arrives.",
        fact: "💡 If a count finds a shortfall and you give the reason as Spoilage, Breakage/spill, Theft suspected or Over-portioning, SAWIS records it in the Waste log for you — no need to enter it twice.",
      },
      {
        q: "Why won't my count sheet submit?",
        a: "A row with a negative or invalid counted quantity stops the submit and names the items affected. Correct those quantities and submit again — rows are never dropped silently.",
      },
    ],
  },
  {
    id: "waste-log",
    title: "Waste log",
    keywords: [
      "waste", "wastage", "spoilage", "breakage", "spill", "log waste",
      "theft", "over-portioning", "miscount",
    ],
    questions: [
      {
        q: "How do I log waste?",
        a: "Go to Waste log in the sidebar. Pick the item, a reason, the location and department, and a quantity, then click Log waste.",
        fact: "💡 Picking an item that already has stock on hand somewhere auto-fills the location and department from wherever it's held, so you usually only need to correct those if the waste happened somewhere else.",
      },
      {
        q: "Does logging waste affect my stock count?",
        a: "Yes — logging waste immediately deducts that quantity from on-hand stock at the location and department you picked, the same as it would if the item had genuinely gone out the door. There's no separate step needed to update stock afterward.",
      },
      {
        q: "How is a waste event's value worked out?",
        a: "From the item's cost at the moment you log it (its default supplier's price, or the cheapest linked price when there is no default) — shown next to the item picker as soon as you choose one. If the item has no supplier price on file yet, it logs at £0 until one is linked; a price you link afterward doesn't retroactively update entries already logged.",
      },
      {
        q: "What reasons can I pick when logging waste?",
        a: "Spoilage, Breakage/spill, Over-portioning, Miscount, Theft suspected, Delivery short, Used in special, or Other.",
      },
      {
        q: "How do I see waste broken down by reason?",
        a: "Waste log's own \"By reason\" card (next to Recent waste) breaks down all-time waste value by reason. The Recent waste table beside it can also be filtered to one reason at a time using the chips above it.",
      },
      {
        q: "What do the numbers at the top of Waste log show?",
        a: "Three cards: total waste value and number of events logged over the last 7 days, and the costliest reason over that same period. Waste as a percentage of sales isn't tracked on this page — for an item's waste against a target, open the item and look at its Waste card.",
      },
      {
        q: "How do I enter a waste % (waste target) for an item?",
        a: "Go to Items, open the item, open its Stock tab and find the Waste card. Type your predicted spoilage in Target waste (%) and press Save. SAWIS then compares it with the item's actual waste — logged waste against sales usage over the last 90 days — and shows a gauge, a six-month trend and a tag: On track, Investigate (actual is at least two points over target), No target set or No data yet.",
        fact: "💡 You can set targets in bulk with the waste_pct column on the Items tab of the Excel import template; fill it on a new row, or ask SAWIS to update existing items in bulk for you. Actual waste needs some sales or waste logged before it shows a number.",
      },
      {
        q: "Why is there waste in the log that I didn't enter?",
        a: "When a stock count finds a shortfall and the reason is Spoilage, Breakage/spill, Theft suspected or Over-portioning, SAWIS adds a matching waste entry for you. Miscount, Delivery short, Used in special and Other are not treated as waste. The When column shows the date and time each entry was recorded.",
      },
      {
        q: "Does logging waste count as doing a stock count?",
        a: "No. Logging waste adjusts stock, but only submitting a count sheet marks a section as counted — so it never turns a section card green or moves its next due date.",
      },
    ],
  },
  {
    id: "eod-reports",
    title: "End of day & Reports",
    keywords: [
      "end of day", "eod", "sales", "reports", "cogs", "food cost",
      "overhead", "margin", "scan receipt", "daily receipt",
    ],
    questions: [
      {
        q: "How do I import today's sales?",
        a: "Go to End of day in the sidebar. Two ways in: drag and drop a CSV export from your POS onto the dropzone, or click 📷 Scan end-of-day sales just below it to photograph the till's printed end-of-day summary instead and review the read-back items before confirming. The page also shows the date of your last import, so you can spot a gap.",
        fact: "💡 Scanning a photo also reads the sale date straight off the till printout and fills it in for you — it's still an editable field on the review screen, so it's worth a glance before you import in case the printout's date format threw it off.",
      },
      {
        q: "What are the End of day tabs?",
        a: "End of day has up to three tabs. Sales (managers and above) shows real sales, food cost and margin for the period you pick, plus a comparison against a previous period, a rolling average, or another period you choose. Actions (everyone) is the live to-do overview — see the Actions tab topic. Reorder (managers and above) lists items below par. Staff only see Actions. Sales used to be called Overview, and Actions used to be called Tasks.",
      },
      {
        q: "How is food cost worked out?",
        a: "From the actual stock movements each sale caused, valued at the price on file when that stock was used — not a theoretical recipe cost.",
      },
      {
        q: "Why does a report show an item's cost as £0?",
        a: "That ingredient has never had a supplier price linked, so its cost can't be calculated yet — link a price on the item's page to fix it going forward.",
      },
      {
        q: "Where do I see menu-item performance?",
        a: "Go to Reports in the sidebar (managers and above). Overview shows the key figures with a small trend line and a comparison with the period before, food cost by day, and where waste and ingredient cost went. Menu map sorts every dish into Headliners, Crowd pleasers, Hidden gems and the Chop list, with a suggested next step for each. The Export CSV button is for Admins only, and it asks for your password every time.",
      },
      {
        q: "How do I see a different week or month on Reports?",
        a: "Use Week or Month at the top of Reports. The arrows step to the week or month before (and back again), and the calendar button lets you jump to any date: pick a day and you get that Monday-to-Sunday week, or that whole month. Without a choice, Week shows the last 7 days and Month shows this month so far. Every figure is compared with the week or month before the one you're looking at, and Download PDF prints whatever is on screen.",
      },
      {
        q: "How do I download a report as a PDF?",
        a: "Admins see a Download PDF button on Reports. Click it, tick the sections you want, and type your password (it asks every time; nothing downloads if it's wrong). Your browser's print window then opens: choose Save as PDF as the printer. On a phone, the same print option offers Save as PDF or Share.",
      },
      {
        q: "What do Headliners, Crowd pleasers, Hidden gems and Chop list mean?",
        a: "On Reports → Menu map each dish is placed by how much of the menu it sells and how much each one earns, against this period's averages. Headliners sell well and earn well: protect them. Crowd pleasers sell well but earn little: reprice or trim the cost. Hidden gems earn well but sell little: promote them. The Chop list sells little and earns little: rework or drop them. Dishes with an ingredient that has no price on file are left out until the price is fixed. Tap a dot and use Open recipe to go straight to that dish; Back returns you to this chart.",
      },
      {
        q: "Does linking a new supplier price change past reports?",
        a: "No — past sales keep the cost that was current when they happened, so historical reports never silently change.",
      },
    ],
  },
  {
    id: "notifications",
    title: "Notifications & calendar",
    keywords: [
      "notification", "notifications", "bell", "calendar", "delivery",
      "reminder", "inventory check", "push",
    ],
    questions: [
      {
        q: "What does the notification bell show?",
        a: "Items currently below par, plus any upcoming delivery reminders or inventory-check-due alerts for your locations. It sits top-right on every page, next to the ? help button.",
      },
      {
        q: "How do I open the delivery calendar?",
        a: "Click the date shown next to the notification bell, top-right of any page.",
      },
      {
        q: "What do the different dots on the calendar mean?",
        a: "A filled blue dot is an expected delivery, a filled green dot is one already received, and a hollow ring is a supplier's regular weekly delivery day rather than a specific dated order.",
      },
      {
        q: "How do I set reminder timing for deliveries?",
        a: "Go to Settings, open the Locations tab and find the \"Delivery reminders & inventory checks\" card — an Admin can set how many days ahead of an expected delivery the reminder should appear, per location.",
      },
      {
        q: "Can I get a notification on my phone or desktop, not just in the app?",
        a: "Yes — turn on browser push notifications from that same \"Delivery reminders & inventory checks\" card in Settings. It works per device, so turn it on separately on your phone and your laptop if you want both.",
      },
    ],
  },
  {
    id: "team-roles",
    title: "Team & roles",
    keywords: [
      "team", "role", "roles", "admin", "manager", "staff", "permission",
      "login", "last active",
    ],
    questions: [
      {
        q: "What can an Admin do that a Manager or Staff member can't?",
        a: "Only Admins can open Settings, delete a draft purchase order, remove PO attachments, reset a teammate's password, and export Reports as CSV (that asks for their password each time). Getting the whole catalogue out at once goes through the SAWIS team; see “Can I export all my data?”. Managers and Finance run the day-to-day screens, including ordering, allergen confirmation and sections; Staff have a lighter view — see “What can staff see and do?”.",
      },
      {
        q: "How do I add a team member?",
        a: "Go to Team in the sidebar and click + Add team member, top right. Enter their email, pick a role (one of the built-in roles or one you made yourself) and a location — they can sign in once their account is set up.",
      },
      {
        id: "custom-roles",
        q: "How do I create or change a role?",
        a: "An Admin opens Settings and the Roles tab. Press + New role, name it (for example Sous chef or Accountant) and choose what to start from: a blank role or a copy of Manager, Finance or Staff. Then switch things on or off in the groups (End of day, Items, Recipes, Procurement and so on). Switching something on also switches on what it needs, and switching it off also switches off what depends on it; a note tells you when that happens. Use the search box to find a permission by word, and the All, On, Off and Changed buttons to review. Money marks permissions that show costs, prices or sales figures, and Delete marks ones that remove records. The menu preview on the right shows what the role will see. Press Save changes: everyone with that role sees the change the next time they open SAWIS. You can make as many roles as you like. Then give people their role on the Team screen. Built-in roles can be changed too (Reset to default puts one back), except Admin, which always has everything.",
      },
      {
        q: "How do I give one person different access from everyone else?",
        a: "Roles, not per-person switches, decide access. On Team, click Edit on the person and press Make a role for them. SAWIS creates a role named after them, starting with the switches of the role they have now, and gives it to them. Then open Settings, Roles, and switch things on or off for that role.",
      },
      {
        q: "How do I let someone use Count sheets but not see Live stock?",
        a: "Open Settings, Roles and choose their role (or make a new one). In the Inventory group keep Open Inventory and Do stock counts on, and switch See live stock off. Leave Add and edit sections off as well. They then see Inventory with Count sheets only: no Live stock tab, no quantities on hand or stock value there, and no Manage sections tab. The Count sheet still shows the system's expected quantity beside each item while they count. Roles are chosen for people on the Team screen.",
      },
      {
        q: "How do I delete a role?",
        a: "Open Settings, Roles and press Delete on a role you made. If people have it, choose another role to move them to first, so nobody is left without access. Deleting a role never deletes people or their history. The built-in roles cannot be deleted. Adding, removing and editing people, the Roles screen, billing and account, and switching on Connect your AI can only ever be done by an Admin.",
      },
      {
        q: "Why can't my staff see costs?",
        a: "The built-in Staff role starts with item costs and recipe costs and margins switched off, so staff see menu prices, quantities and the method but not what things cost. To change it, open Settings, Roles, choose the role and switch on Item costs or Recipe costs and margins. Waste value stays on for Staff so they can see what logged waste was worth.",
      },
      {
        q: "How do I change which location a team member works at?",
        a: "An Admin goes to Team, clicks Edit on the person, and picks a Location: one venue, or All locations. Someone on All locations sees every venue's sales, costs and stock, and managers on All locations get the All tab on End of day and Reports. Someone on one venue sees that venue only. Save changes edits just that entry; if the person has several entries (for example two venues), change each one separately. SAWIS will not save a change that would give the same person two identical entries for the same location and department.",
      },
      {
        q: "Where do I see who's actively using the app?",
        a: "Team shows a Last active column for each member.",
      },
      {
        q: "I forgot my password — what do I do?",
        a: "Ask an Admin: on Team, click Reset password on your row and they set a new one for you (they'll need to tell you what it is). There's no emailed reset link yet. If you're the only Admin, contact SAWIS support.",
      },
      {
        q: "How do I change my own password?",
        a: "Admins go to Settings, open the Account tab, find the Password card, enter the Current password, the New password twice and click Change password. Only Admins can open Settings, so Managers, Finance and Staff ask an Admin to reset it from Team.",
      },
      {
        q: "What can staff see and do?",
        a: "Staff land on End of day → Actions, which shows their assigned counts, upcoming checks and a waste-log reminder (no cost or ordering data). They can use Inventory count sheets, the Waste log, and read Items, Recipes and purchase orders view-only. They can receive a sent PO, print the allergen Print sheet and read allergens, but can't edit items or recipes, confirm allergens, place orders, scan receipts, or see Sales, Reorder or Reports.",
        fact: "💡 If someone on your team says a button is missing, check their role first — Staff, Manager, Finance and Admin each see a different set.",
      },
    ],
  },
  {
    id: "settings",
    title: "Settings",
    keywords: [
      "settings", "currency", "overhead", "import", "template", "category",
      "import supplier list", "square", "pos", "integrations", "connect", "till",
      "claude", "ai", "assistant", "connector", "chatgpt",
    ],
    questions: [
      {
        id: "connect-own-ai",
        q: "How do I connect my own AI app, such as Claude, to SAWIS?",
        a: "Open Settings and the Connect your AI tab (it only shows if your package includes it). Under What your AI app can read, use the toggles to choose what to share, or Select all. Deliveries, Stock levels, Waste log and Stock counts are shared as names and quantities. Prices and costs, Sales and margin, and Recipes and dish costing are money figures: each one asks for your own agreement every time you switch it on, and stays off until you do. Nothing is shared until you tick the agreement and press Switch on, and you can change the toggles at any time afterwards; a change applies to the next question. Then in Claude open Settings, then Connectors, then Add custom connector, paste the address shown on the Connect tab, click Connect, sign in with your SAWIS email and password and choose Allow access. Claude also asks each person whether it may use each tool (Always allow or Needs approval); that setting is Claude's own and is separate from the toggles in SAWIS. Your AI app only reads what you switched on, for the locations the person can open. It never sees supplier contact details, staff details, notes or invoice photos, and it cannot change anything. Amounts stay in each location's own currency and are never converted. To use ChatGPT instead, switch to ChatGPT on the Connect tab: open chatgpt.com/plugins on the web, click the plus or Add button, choose Create MCP app (also called Add custom MCP server), paste the same address, choose OAuth and sign in with your SAWIS email and password. After you change a toggle, people may need to start a new chat, or reconnect, in their AI app to see new tools. In ChatGPT, refresh the connector's tools or add it again. To use Gemini, switch to Gemini on the Connect tab and press Create sign-in details (an Admin does this once). SAWIS shows a Client ID and a Client Secret; copy the secret straight away, because it is shown only once and can be replaced with Make a new secret. Then open gemini.google.com/customize/connectors, click Custom, paste the address as the MCP server URL, open Additional settings and paste the Client ID and Client Secret, then sign in with your SAWIS email and password and choose Allow access. Each person adds it in their own Gemini with the same Client ID and Secret. Gemini warns that Google has not reviewed a custom app; that is expected. Only Admins, Managers and Finance can connect. Once it is on, the tab has three parts: Connect (what your AI can read, the address, the steps and who is connected; Disconnect signs one person out), What it reads (the toggles) and Activity (what was read recently). The Switch off button at the top right signs everyone out at once.",
      },
      {
        q: "Where is everything in Settings?",
        a: "Settings is for Admins and is split into five tabs along the top. Locations holds each location's currency, food and drink targets and monthly overhead, plus Delivery reminders & inventory checks. Catalogue holds Item categories and Names on your invoices. Import holds Import recipes & items and the supplier price list template. Integrations holds the Square connection. Account holds your Password. Settings opens on Locations, and anything you have typed in one tab is still there when you switch tabs.",
      },
      {
        q: "How do I connect Square so my sales come in by themselves?",
        a: "An Admin goes to Settings, opens the Integrations tab and presses Connect Square. You sign in to Square and allow SAWIS to read your orders, then Square sends you back here. Under Locations, choose which SAWIS location each Square location feeds, and press Sync now. SAWIS only reads sales — it never changes anything in Square — and it pulls finished days, so today's sales appear once the day is over. If you don't see a Connect Square button, Square isn't set up on your SAWIS server yet.",
        fact: "💡 You can still upload a CSV on End of day at any time. A dish that already has sales for a day from a CSV is left alone, so nothing is counted twice.",
      },
      {
        q: "What does Items to match mean under Square?",
        a: "Square names items its own way. When a Square item doesn't match a dish in SAWIS, its sales are held back and listed under Settings → Integrations → Items to match. Under each item SAWIS suggests the dishes with the most similar names (Did you mean). Tap one, or search for another dish yourself, then press Match. SAWIS never matches anything on its own, and it remembers the choice and adds the held sales straight away. Press Not a dish for things that aren't on your menu, such as a gift card or a service charge, and they are skipped from then on.",
      },
      {
        q: "Can I choose what time Square sales are pulled?",
        a: "Yes. An Admin goes to Settings → Integrations and, under Daily sync, picks the hour in Pull sales from. SAWIS pulls your finished days once a day from that hour, in the time zone of your location (shown there). A later hour does not add today's sales, because a day is only pulled once it is over. Sync now pulls everything up to yesterday at any time.",
      },
      {
        q: "Square says it needs reconnecting. What do I do?",
        a: "An Admin goes to Settings → Integrations and presses Reconnect Square, then signs in to Square again. Sales are paused until you do, but nothing already pulled is lost, and the days missed are pulled the next time you sync.",
      },
      {
        id: "locations-settings",
        q: "What do the Locations settings mean?",
        a: "Currency only changes which symbol that location's prices and reports show. It is display only and does not convert money. Monthly overhead (rent, labour, utilities and other fixed costs, entered per month) feeds End of day's net margin estimate and the break-even on Reports; leave it blank to skip those. Recipe costs are ingredient costs only and never include overhead. The Food and Drink target % is what Reports and each recipe's own page flag as over or under. The VAT registration number is optional and only appears on the Purchases report.",
      },
      {
        id: "default-supplier-question",
        q: "What is the \"make this supplier the default?\" question?",
        a: "When an item has a default supplier but its last few received orders in a row all came from another supplier, SAWIS asks a manager if that supplier should become the default. You see it on the item's Suppliers section and under End of day > Actions > Supplier suggestions, with the cost per unit now and if you say yes (higher costs are shown in amber). Make default changes the cost and re-costs recipes. Not now asks again after the next received order from that supplier. Keep current stops asking for that item. Nothing ever changes by itself. An Admin sets how many orders in a row (3 to start with, 0 turns it off) in Settings > Catalogue.",
      },
      {
        id: "supplier-prices-setting",
        q: "What does the Supplier prices setting do?",
        a: "Recipes and stock are costed at an item's default supplier. With no default, the cheapest supplier price is used, but a supplier with no delivery or price update for this many days is left out while another supplier is current. It stays linked and comes back when it delivers, sends a newer price list or you confirm its price. See \"What does resting mean\" under Items & Recipes. Only an Admin can change the number of days (14 to 730).",
      },
      {
        q: "How do I change the currency for a location?",
        a: "Go to Settings, open the Locations tab — an Admin can set each location's currency, food and drink targets and monthly overhead there. Overhead is entered per month in four lines (rent, labour, utilities, other fixed costs) and the total is added up for you.",
      },
      {
        q: "Where do I download the import template?",
        a: "Go to Settings, open the Import tab and find the Import recipes & items card — click ⇩ Download blank template. It is an empty workbook with column headings, drop-down lists and a Read me tab explaining each column. It holds nothing from your own catalogue, so any Admin can download it without a password. To get your own items, recipes and prices out in a file, see “Can I export all my data?”.",
      },
      {
        q: "Can I update categories, costs, VAT, par levels, waste % and allergens for existing items from the template?",
        a: "Yes, in a file that already lists your items: Admins do not get that file themselves, so ask SAWIS (Settings → Import → Your data → Ask SAWIS for an export, or ask the SAWIS team to make the changes in bulk for you). In such a file, on the Items tab change category, vat, par_level, cost, waste_pct or the allergen_1 to allergen_6 dropdowns on any grey \"existing\" row and upload the file again. Only rows you actually changed are updated. Cost is the price per base unit (per g, ml or piece) from the supplier on that row: only the price changes, the supplier's own unit and pack stay, and recipe costs follow. A supplier name plus a cost that the item doesn't have yet adds that supplier. Allergens replace the item's tags and mark it reviewed; leave all six blank to leave tags alone. VAT is the rate as a whole number (20 for 20%); open purchase-order lines without their own rate follow it, received deliveries keep theirs. Par level is for the location chosen on the import card. A category must already exist (pick it from the dropdown); an item with no VAT rate of its own then uses the new category's rate. Name, base unit and supplier cannot be changed from the file — do that on the item's own page. Rows you didn't touch change nothing.",
      },
      {
        q: "What's the difference between the template import and \"Import menu list\"?",
        a: "The template import (the Import recipes & items card) is the primary way to bring in your items and recipes in bulk. \"Import menu list\", inside that card under Advanced, instead prefills the template from your POS export, if you have one.",
      },
      {
        q: "What's the difference between Import recipes & items and Import supplier list?",
        a: "They're easy to mix up but do opposite things. Settings → Import recipes & items (this page) creates new Item or Recipe records for your own menu and stock list from a spreadsheet. Procurement → Suppliers → a supplier → ⇪ Upload price list instead uploads one supplier's product catalogue so SAWIS can suggest which of your existing items they stock — it never creates new items on its own, only suggested links you confirm.",
      },
      {
        q: "How do I add a new item category?",
        a: "Categories can be created directly from any item's Category field while editing it.",
      },
      {
        q: "How do I delete a category I don't use?",
        a: "An Admin goes to Settings, opens the Catalogue tab and finds the Item categories card. Each category shows how many items use it. One marked Unused has a Delete button (click it, then Confirm delete), and if several are unused, Delete all unused removes them in one go. A category that items still use can't be deleted: move those items to another category first, then it shows as Unused. Deleting a category never deletes items. Managers can also reach the same pop-up without Settings: click Manage categories under the Category field on an item page, or at the bottom of the Category filter on the Items list.",
      },
      {
        q: "How do I set my food and drink cost targets?",
        a: "Settings → Locations tab: each location has a Food target and a Drink target (%) beside its currency. Change them and save. They drive the green, orange and red cost colours and the Actions tab's Cost breaching target list, and start at 30%. A single dish can override them in its own Cost & margin tab (Cost target %); clear that box to follow these again.",
      },
      {
        q: "How do I change my password?",
        a: "Settings → Account tab → Password card (Admins). Enter your Current password, the New password twice, then click Change password. Forgotten it? Another Admin can reset it from Team.",
      },
      {
        q: "Why does SAWIS ask for my password when I download something?",
        a: "Reports' Export CSV and PDF contain your costs, prices and suppliers, so an Admin has to retype their password before each download. It asks every time on purpose, and nothing is downloaded if it's wrong. Exporting your whole catalogue has its own rules: see “Can I export all my data?”.",
      },
    ],
  },
  {
    id: "tips",
    title: "Tips & shortcuts",
    keywords: ["tip", "tips", "shortcut", "shortcuts", "faster", "quick", "hidden", "easy to miss", "shift"],
    questions: [
      {
        q: "Can I ask Help a question in my own words?",
        a: "Yes. Tap the ? button at the top right to open Help and type your question in the box; the best matching answers appear straight away. If your business has the Layer package, an Ask the assistant button appears under the box: it writes a short answer from this same Help text and lists the Help entries it used under More in Help. It can only explain how to do things; it cannot see or change your data, so please don't type personal or customer details. Questions are saved without your name, with emails and long numbers removed, for 90 days so we can improve Help.",
      },
      {
        q: "What shortcuts are easy to miss when reviewing allergens?",
        a: "Shift-click a second tick box to tick a whole run. After typing in the search box, Select all shown ticks every match. The dark bar at the bottom appears only once something is ticked, and holds Clear, Add allergen… and Confirm. Looks right on a suggested item confirms the tags exactly as shown. On the By dish tab, confirming a dish's ingredients is what removes the † from its printed card.",
      },
      {
        q: "What shortcuts are there in lists and filters?",
        a: "Click a filter chip's name to reopen its values, or its × to clear it. On Items, archived items show with an Archived badge; use the Status filter and pick Active to hide them. On an item, the Used in recipes chips jump straight to each recipe. On Recipes, filter first and then Print sheet's “What is showing now” prints just that group. In Items, the ⚠ Review allergens button shows how many items still need checking.",
      },
      {
        q: "What shortcuts are there for counts and daily jobs?",
        a: "On Inventory → Count sheets the whole section card opens its sheet. On the Actions tab every tile line and every Latest updates row opens the thing it mentions, and the tiles refresh themselves about once a minute. A scheduled section turns green on its own when you submit its count and turns due again by itself on the next due date.",
      },
      {
        q: "Where do I find things that were renamed?",
        a: "End of day → Overview is now Sales and Tasks is now Actions. The Recipes button 🖨 Allergen sheet is now 🖨 Print sheet. Items → Import items no longer exists: bulk imports for items and recipes are one workbook, in Settings → Import recipes & items.",
      },
      {
        id: "export-all-data",
        q: "Can I export all my data?",
        a: "Yes, and it is free. Your items, recipes, ingredients, amounts, allergens, suppliers and prices belong to your business. To get all of them at once as an Excel file, an Admin opens Settings → Import, finds the Your data card and presses Ask SAWIS for an export. The SAWIS team prepare the file, send it to you within 5 working days and get in touch to see what you need. The other Admins are told in their bell that a request was made. You can also write to support@sawis.ai at any time. Your everyday exports you can do yourself: Reports has Export CSV and PDF buttons, and Procurement has the purchases report for your accountant. If you only want to set up your menu faster, press Ask SAWIS to set it up and the team load your first items, recipes and prices for you.",
        fact: "💡 The Your data card also has Ask SAWIS to set it up: the SAWIS team can load your first menu, items and prices for you.",
      },
      {
        id: "install-app",
        q: "How do I put SAWIS on my phone's home screen like an app?",
        a: "Open SAWIS in your phone's browser and sign in. On an Android phone, tap ⬇ Install SAWIS on this phone in the side menu (open the menu with the ☰ button at the top), or tap Install on the banner at the top of the screen, then confirm. On an iPhone or iPad, open SAWIS in Safari, tap the Share button (the square with an arrow), choose Add to Home Screen, then tap Add. The SAWIS icon then sits on your home screen and opens full screen, with no browser bars. It is the same SAWIS with the same sign-in, so everyone on your team can do this, whatever their role. The banner only appears on phones, and tapping Not now hides it for 30 days. Once SAWIS is installed the install button and banner disappear. If your phone uses another browser and shows no install button, open the browser's own menu (the ☰ or ⋮ button) and choose Add to home screen; for the full app with no browser bars, open SAWIS in Chrome instead. On a computer, Chrome and Edge show the same ⬇ Install button in the menu, and it also appears there if you want SAWIS in its own window.",
        fact: "💡 On an iPhone, installing SAWIS to the home screen is also what lets it send you notifications from the bell.",
      },
    ],
  },
];
