/** Plain explanations for pricing words, shown in tooltips beside prices. Kept in one place so every page says the same. */
export const PRICE_TERMS = {
  gst: "GST is India's Goods and Services Tax. 18% is added to the course price at checkout and shown on your invoice.",
  gstEstimate: "An estimate at 18%. The exact split (CGST and SGST in the seller's state, IGST elsewhere) is worked out at checkout from your billing state.",
  cgstSgst: "Inside the seller's state, GST is split equally into central GST (CGST) and state GST (SGST).",
  igst: "Outside the seller's state, GST is charged as one integrated GST (IGST).",
  taxable: "The price after any coupon. GST is worked out on this amount.",
  selfPaced: "Every lesson, lab and the certificate, on your own schedule. Start any time.",
  cohort: "The live cohort price: everything in self-paced, plus live classes and 1:1 time with the instructor, on a fixed start date. GST is added at checkout.",
} as const;
