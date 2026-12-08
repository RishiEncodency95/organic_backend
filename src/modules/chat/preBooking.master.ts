/* eslint-disable */
/**
 * Organic Mitra's pre-booking knowledge (made by scripts/build_pre_booking_knowledge.ts from the team's files — do not edit by
 * hand: run `npm run build:pre-booking-knowledge` with the new files instead). Read by chat.preBooking.ts.
 * - PRE_BOOKING_MASTER: the Domestic Pre-Booking Master, English, version 1.4 (approved; policy effective 1 Dec
 *   2026), the parts a visitor can be told about ("Release only approved public text to Organic Mitra").
 * - PRE_BOOKING_ANSWERS: Organic Mitra's approved pre-booking questions and answers, version 1.2 (Hindi and English),
 *   made from the same master. mode: "public" general information; "revised_policy" the revised domestic plan of
 *   1 Dec 2026; "approved_reference" reference prices; "contract_context" a rule whose outcome for a booking depends on
 *   its written terms.
 */
export const PRE_BOOKING_MASTER: { version: string; effective: string; sections: { id: string; title: string; text: string }[] } = {
  version: "1.4",
  effective: "2026-12-01",
  sections: [
    {
      "id": "service",
      "title": "Domestic pre-booking service",
      "text": "From the final journey to the first death anniversary, according to the family's wishes.\nWhat does this service do?\nBharat Organic Expo lets families record plans in advance and create a written domestic package for a named beneficiary. Families may select a vehicle, freezer box, cremation venue, priest, ritual materials, collection and immersion of ashes, thirteenth-day rites, the first death anniversary and help with documents. Selections depend on tradition, preference and budget.\nRecording preferred and alternative arrangements, family contacts and itemised prices can reduce confusion when relatives are in different cities and a vehicle, venue, documents and expenses must be dealt with quickly.\nBharat Organic Expo is the service brand. Namo Gange Wellness Private Limited contracts for and operates the paid Indian service. Moksha Sewa charitable assistance and its payments are separate. Only confirmed service areas in India are covered. Services abroad and international repatriation are excluded.\nBilling and payment\nStep | Rule\nWritten quotation | Show each item, quantity, inclusions, exclusions, third-party amounts, applicable taxes, amount now due and payment date. Obtain express acceptance.\nInvoice issuer | Namo Gange Wellness Private Limited issues the official bill or applicable tax invoice. Identify the agreed “Bill to” recipient and the service beneficiary separately.\nPayment and receipt | Use the verified company account, approved gateway or another official channel, never a personal account or personal Quick Response (QR) code. Receipt each verified advance or instalment with date, amount and booking reference.\nSeparate amounts | Identify crematorium and government fees, sums payable directly to providers and any insurance premium separately. Record official receipts or policy references. Apply tax only where applicable.\nApproved model from 1 December 2026: 12 months, optional renewal at 5%, and payment in full or 6–12 eligible interest-free instalments. Independent insurance, if available, is separate. Give customers dated applicable terms and their quotation. See instalment eligibility and references."
    },
    {
      "id": "summary",
      "title": "Management summary",
      "text": "A customised domestic package can cover final journey arrangements, cremation-day services, selected later rituals, documentation help and optional services. A home address is a contact or service base. It does not determine the place of death, entitle the family to free intercity transport or guarantee nationwide coverage.\nDecision | Direction\nAnnual paid booking | 12-month written term. Optional 5% renewal for a new year. Full payment or 6–12 eligible interest-free instalments. Policy effective 1 December 2026.\nInsurance | Seek an authorised Indian insurer's proposal for eligible unpaid instalments. The company does not issue insurance. The insurer's policy and service agreement are separate.\nDeath in another city | Consider local cremation, transfer to Delhi or transfer of ashes after local cremation. Each depends on lawful written instructions, permissions, availability and separately quoted costs.\nDuring planning, record the family's first-choice location, backup arrangements and trusted contact. Only items agreed in writing form part of the package."
    },
    {
      "id": "payment-types",
      "title": "One order, three types of payment",
      "text": "Component | What the customer receives | What to document\nA. Genuine annual planning services | Planning meeting, preferences, contact confirmation and annual written update as agreed. Record delivery. | Separate term, genuine scope and fair price. Do not relabel an unused funeral-service advance as planning revenue.\nB. Selected custom services | Final journey, cremation or later rites. State location, timing, limits and activation conditions. | Itemise prices and due dates. If the advance structure is not approved, collect the balance only after lawful death and service confirmation.\nC. Insurance premium | Cover, if issued, on the independent insurer's terms. | Record policy or cover certificate, term, beneficiary and instalment protection separately from service money.\nApproved booking sequence\n1. Record the customer, named beneficiary, service base, contacts and requested services. Give an application reference using Pre-Booking Application (F01). An enquiry is not a confirmed booking.\n2. Select scope, primary and backup cities, customs, contacts, included items and transport limits using Service Selection (F04) and Itemised Service Schedule (F04-A).\n3. Issue a versioned quotation, agreement and Quotation and Payment Schedule (F05). Show external costs, tax, due dates, term, renewal and a refund example.\n4. For instalments, record minimum age 18, health-check status and written approval in Instalment Eligibility Record (F11). Record separate insurance only if applicable.\n5. Do not collect the first instalment before written approval. After signed acceptance, payment verification and any applicable cover condition, issue receipt, booking reference, Written Booking Confirmation (F12), service schedule and family contact card."
    },
    {
      "id": "death-notice",
      "title": "How do we learn of a death?",
      "text": "At booking, obtain consent to record a primary and backup trusted contact. Share only the permitted booking reference, official service number and first-call instructions. Give the family a contact card or secure link. Log unsuccessful contact attempts and verify details at renewal. Do not promise automatic death notifications from civil registries, hospitals or insurers.\nDuty team check | Required action\n1. Notification and urgency | Record time, caller, relationship, callback number, named beneficiary, location and immediate needs. A call or WhatsApp message is not proof of death.\n2. Identity | Match booking reference, name, age or date of birth and acceptable identity reference. Pause the relevant action and check the source if names or identities differ.\n3. Evidence of death | Verify an acceptable document from the hospital, treating practitioner or authority as applicable. Medical cause-of-death evidence, civil registration and release authority serve different purposes.\n4. Right to instruct | A named contact may notify the team. Documents, local procedure and any dispute determine who can issue lawful instructions.\n5. Release and activation | Check hospital or mortuary release, permissions, receiving party, route and price. Record Death Notification and Service Activation (F07) and, where applicable, Authority and Transport Order (F15). Confirm service scope in writing. Keep insurance separate.\nSuggested call: “[Name] ji, our condolences to your family. Please tell us where the person is and what the hospital or authorities have advised. We will start helping and confirm transport or cremation after checking the relevant documents.”\nIf the person may still be alive, seek emergency medical help first. The company does not declare death or remove remains in the absence of required confirmation or while an authority's hold applies."
    },
    {
      "id": "location",
      "title": "Local cremation or transfer to Delhi?",
      "text": "A Delhi booking address does not decide the destination. Check lawful release at the place of death, capacity, recorded wishes and current written instructions from the authorised family representative. Do not take irreversible action during a dispute or official hold.\nOption | When to offer it | Scope and cost\nA. Local cremation | The authorised family requests it and the venue, documents and permissions are available. | Transfer only equivalent package items the agreement permits. Itemise local provider differences and remaining advances.\nB. Transfer remains to Delhi | Delhi is preferred, the family gives lawful instructions, source release is secured and road or domestic air-cargo conditions are met. | Quote vehicle, packing, mortuary, embalming, cargo and receiving separately from the Delhi cremation package.\nC. Local cremation, transfer ashes later | Family chooses it or transport of remains is infeasible. Obtain written instructions and ash-handover approval. | Specify urn handover, domestic transfer and Delhi or Haridwar services separately. Check the carrier's rules for ashes.\nD. Instructions or permission pending | Family disagreement, uncertain identity, police hold or no authorised person to instruct. | Pause action. With authority, explain safe holding arrangements and accumulating costs in writing. Do not assume consent for any venue, payment or cremation.\nJaipur example. Ask whether the family prefers Jaipur cremation, transfer of remains to Delhi or local cremation and later transfer of ashes. Check with the Jaipur hospital or authority first. Compare available timing, inclusions and travel costs. The civil registration jurisdiction generally follows the place of death. Cremation in Delhi does not change the fact the death occurred in Jaipur."
    },
    {
      "id": "transport",
      "title": "Road, domestic air cargo and handover",
      "text": "Intercity or interstate road transfer\nVerify lawful source release, identity, applicable police or authority permissions, vehicle and provider credentials and destination acceptance. Record route, timings, wait, stops, cooling or packing and backup vehicle. Do not apply one state's or route's rules to all of India. Record names, times, vehicle, seals or tags and documents at departure and receipt.\nDomestic air cargo\nConfirm flight, packaging, consignor, recipient and accepted documents in writing with the carrier. For example, Air India's cargo frequently asked questions identify death documentation, embalming proof for a coffin, police documentation for natural or unnatural deaths and cremation proof for ashes. This is a carrier example, not a universal road-transfer rule.\nHold or change | Action\nPolice hold, medico-legal case (MLC) or post-mortem | Do not move remains, change the route or start cremation before applicable written clearance. A First Information Report (FIR) or medico-legal case reference is not a release.\nDestination refuses vehicle or documents | Source and receiving coordinators should confer before unloading. Obtain consent for an alternative venue, holding arrangement and cost.\nWeather, route closure or cancelled flight | Explain timing and safe alternatives. Obtain approval for new costs. Track receipts and refunds.\nDeath outside India | Overseas work, cross-border transport and import are not covered. A separate domestic request may be evaluated after lawful arrival in India. Insurance territory is separate.\nRecord issuer, official source, verification date and owner in a city-, venue- and carrier-specific document checklist."
    },
    {
      "id": "rates",
      "title": "Three verified package rates",
      "text": "The prices in Family Service Rate Card–2026 and My Final Journey – Proposal (2) agree. Give the binding total in a written quotation. These references do not fix all future prices for life.\nPackage | Reference price | Written scope\nSamman Sewa | ₹29,999 | 12 services for the day of a wood cremation.\nShraddha Sewa | ₹69,999 | The 12 Samman services and 10 arrangements for ash collection and immersion.\nMoksha Sankalp Sewa | ₹1,49,999 | The 22 Shraddha arrangements plus 12 rites and family support through the thirteenth day.\nApply Goods and Services Tax (GST) only where applicable. Confirm venue charges, distance, timing and separately payable amounts before payment. Do not charge twice for an included cost.\nThe smaller standalone prices are proposed. The separate proposal does not quote the Gayatri Mantra Jap or Garud Puran Katha rates, which come from the rate card only.\nFor any applicable package, record the agreed cremation component in Itemised Pricing Schedule (F05-A) before taking payment. List ashes, later rites and extras separately. Record actual payment allocation in Receipt Allocation Record (F05-B)."
    },
    {
      "id": "samman",
      "title": "Samman Sewa and standalone essentials",
      "text": "Samman Sewa is ₹29,999. Both documents list these 12 arrangements. Confirm quantities, location, vehicle limits and exclusions in the customer's quotation.\nIncluded service\n1. Family contact and activation | 7. Crematorium and agreed charge coordination\n2. Bamboo bier and preparation | 8. Cremation priest at the crematorium\n3. Preliminary rites at home | 9. Agreed wood and pyre materials\n4. Cremation materials | 10. Basic floral tribute on the bier\n5. Agreed coffin or dignified cover | 11. Fifty 500 millilitre bottles of water\n6. Local hearse | 12. Cremation-day coordinator\nStandalone item — proposed | Rate | Limit\nFinal Journey Service | ₹5,999 | One local vehicle in Delhi and the National Capital Region (NCR), up to 60 kilometres in the rate card.\nBier and ritual materials | ₹9,999 | Bamboo bier, shroud, white cloth, rope and standard materials.\nCremation priest | ₹5,999 | One qualified priest.\nFreezer box, outstation travel, extra waiting, a special coffin, extra wood and later rituals are excluded unless agreed in writing."
    },
    {
      "id": "shraddha",
      "title": "Shraddha Sewa and standalone ash services",
      "text": "Shraddha Sewa is ₹69,999. It adds these 10 arrangements to all 12 Samman services. The air-conditioned vehicle seats six family passengers excluding the driver.\nIncluded service\n13. Collection of ashes and priest | 18. Materials for immersing ashes\n14. Ash urn and wrapping | 19. Ghat and standard boat assistance where permitted\n15. Family vehicle with return journey | 20. Religious guidance\n16. Ghat and agreed local arrangements | 21. Travel and coordination with the same priest\n17. One priest for immersion | 22. Service completion and available records\nStandalone item — proposed | Rate | Limit\nAsthi Sanchayan, collection of ashes | ₹2,999 | Priest, urn, standard materials and coordination.\nAsthi Visarjan, immersion of ashes | ₹5,999 | Priest, ghat, materials and standard boat help where applicable. No family transport.\nAsthi Visarjan Yatra, immersion journey | ₹29,999 | Same-day Haridwar return, six passengers, agreed 450 kilometres round trip, ghat and rites.\n450 kilometres return is a proposed Shraddha limit. Confirm route, distance, driver, fuel, standard tolls, parking and applicable state charges in writing."
    },
    {
      "id": "sankalp",
      "title": "Moksha Sankalp Sewa and separate rites",
      "text": "Moksha Sankalp Sewa is ₹1,49,999. It adds the following 12 arrangements to all 22 Shraddha services according to the family's agreed tradition.\nIncluded service\n23. Shok Shanti Paath, peace prayers | 29. One simple meal and agreed offering for up to 13 Brahmins\n24. Guidance for daily Tarpan offerings | 30. Memorial prayer gathering coordination\n25. Dashgatra, tenth-day rites | 31. Family-approved digital tribute\n26. Ekadashah, eleventh-day rites | 32. Family liaison and ritual calendar\n27. Dwadashah or Sapindikarana, twelfth-day rites | 33. Coordination of documented final wishes\n28. Terahvi or Trayodashi, thirteenth-day rites | 34. Service completion and available evidence\nStandalone item — proposed | Rate | Limit\nShanti Paath | ₹5,999 | One prayer arrangement, priest and standard materials.\nTrayodashi | ₹5,999 | One prayer arrangement, priest and standard materials.\nAdditional meals, venue hire, tents, sound and daily in-person priest attendance are excluded unless agreed separately in writing."
    },
    {
      "id": "jap-katha",
      "title": "Gayatri Mantra Jap and Garud Puran Katha",
      "text": "Service | Chant count or duration | Reference price\nGayatri Mantra Akhand Jap, continuous chanting | 31,500 mantras | ₹21,000\nGayatri Mantra Jap | 62,500 mantras | ₹31,000\nGayatri Mantra Maha Jap | 1,25,000 mantras | ₹51,000\nGarud Puran Katha | 3 days, 6 chapters | ₹15,000\nGarud Puran Katha | 5 days, 6 chapters | ₹21,000\nGarud Puran Katha | 7 days, 6 chapters | ₹31,000\nGarud Puran and uninterrupted mantra recital | 1,25,000 mantras; agree recital duration in writing | ₹71,000\nConfirm duration, officiant count, continuous recitation arrangements, standard materials and price limits. The standalone Katha rate card specifies one reader, two recitals daily and a programme of approximately two to three hours.\nThe standalone rate-card numbering skips number 15. Do not invent an item or a price. Use a separate approved written quotation for unlisted ash services and other rites."
    },
    {
      "id": "term",
      "title": "Payment and year-end treatment",
      "text": "Term | Approved approach\nOne year | Record exact start and end, instalment or cover status and service activation event. Distinguish no death during the term from a death in term reported later.\nOptional 5% renewal | Before applicable tax, on the original approved company-service value in Quotation and Payment Schedule (F05). ₹30,000 gives ₹1,500. Tax and independent premium are separate. State the next-year benefit. No automatic debit or carry-forward without fresh acceptance.\n6–12 interest-free instalments | ₹30,000 means six payments of ₹5,000 or 12 of ₹2,500. Distinguish service payments from premiums. Write missed-payment, grace-period and cancellation rules. Do not assume a new grace period under an older agreement."
    },
    {
      "id": "insurance",
      "title": "What we can do for an insurance claim",
      "text": "Stage | Bharat Organic Expo | Insurer or family\nBefore booking | Disclose whether independent cover is available. Refer only through the authorised channel. | Insurer explains proposal, Know Your Customer (KYC) checks, health, eligibility, term, nominee and premium.\nPolicy issued | Securely link policy reference and booking. Confirm the customer received it. | Insurer issues policy or applicable certificate. Prior payment alone does not start cover.\nDeath and claim | On lawful instruction, help with checklist, claim reference and administration. Activate services separately. | Insurer checks claim form, policy, certificates, identity and authority.\nClaim pending or declined | Do not imply a decision. Offer separately approved urgent service funding or alternatives and the authorised grievance channel. | Insurer decides and gives reasons, grievance and appeal routes.\nAsk the insurer whether cover is for eligible unpaid instalments or a separate death benefit, who is insured and who receives it, limits, age and underwriting, onset, waiting periods, exclusions, default, payment recipient and who funds care while a claim is pending. Agree in writing the permitted sales, fee, premium and administrative role. Do not sell insurance, collect premiums or approve claims without authority.\nFor banking, pension or Employees' Provident Fund (EPF) support, give the relevant institution's checklist and assist with lawful authorisation and secure submission. Use Universal Account Number (UAN), passbook or bank details only when necessary and securely. Do not take money or One-Time Passwords (OTP) for this assistance. Refer disputed succession, wills or court and legal-heir matters to qualified counsel."
    },
    {
      "id": "family-roles",
      "title": "Preventing family disputes",
      "text": "Role | Record before booking | No automatic right\nNamed beneficiary | Full name, necessary identity, first and backup choices, capacity and informed consent as relevant. | Recorded wishes are not a will or an overriding legal instruction.\nBooking customer or payer | Relationship, payer, authorised contact, receipt and refund contact. | Payment does not authorise taking custody, deciding rites or collecting insurance.\nTrusted contact and backup | Name, phone, relationship and disclosure permissions. Record family awareness or consent if feasible. | A communication route, not a legal or insurance nomination.\nLawful decision-maker at death | Verify according to applicable local procedure and evidence at the time. | First caller and legacy contacts do not decide a dispute.\nInsurance nominee or beneficiary | Record separately under the insurer's process. | A service order does not change an insurance nomination.\nRecord first-choice and fallback plans, cost limits and role separation. Share a one-page authorised summary with family. Keep dated version and acceptance histories for every preference change. Keep transfer, irreversible steps, extras and insurance separately documented. Where authority, permission or identity is unclear, keep helping but pause irreversible work.\nA signed preferences sheet does not remove legal rights. The company does not decide family disputes or guarantee they will not occur."
    },
    {
      "id": "disputes",
      "title": "Handling disputes and holds",
      "text": "Situation | Duty team | Finance or Legal\nConflicting family instructions | Log both identities, relationships, instructions and times. Pause removal and cremation. Seek authority for safe storage. | Verify lawful directions. Do not choose local or Delhi cremation without resolution.\nNo contact can be reached | Try primary and backup channels. Follow hospital or authority directions if unknown. | No unilateral private action. Unclaimed cases follow separate Moksha Sewa or authority procedures.\nFamily disputes scope or price | Show agreed version and receipt. Obtain new written order for new items. | Preserve messages, advertising and receipts. Do not unduly delay undisputed refunds.\nSuspicious death or identity | Wait for competent authority, or seek emergency medical help if life is possible. | Keep proof of identity, release and hold. Verify applicable permissions.\nObtain voluntary written acceptance. Show total price, taxes, versioned service terms, actual refund procedure and grievance contact. Do not impose undisclosed charges, unfair penalties or clauses restricting statutory rights. Apply e-commerce complaint timelines where applicable and include the notified 1 January 2027 changes in the release checklist.\nThe published waiver and 30-day missed-instalment grace period must be read with the accepted booking. Do not impose new insurance-based terms unilaterally. Keep dated snapshots of public terms and quotations and align channels on the new effective release date."
    },
    {
      "id": "G01-1",
      "title": "Domestic Pre-Booking Service Agreement (G01) · part 1 of 3 · Service agreement — parties, confirmation and price",
      "text": "Complete the applicable schedules and sign Part 3.\n1. Parties and scope. Namo Gange Wellness Private Limited, operating as Bharat Organic Expo, and the above customer enter into this agreement for services in India. Services are limited to the city, work, quantities and limits confirmed in Schedule A. Overseas services and international repatriation are excluded.\n2. Booking confirmation. An enquiry, preference sheet, quotation, eligibility decision or payment screenshot is not confirmation. After express acceptance, verification of the applicable payment and satisfaction of agreed prerequisites, the company issues the written booking reference and Written Booking Confirmation (F12). Part 3 records schedule versions.\n3. Price and instalments. Quotation and Payment Schedule (F05) records service price, separate external charges, applicable taxes, sums and due dates. Itemised Pricing Schedule (F05-A) records component prices and allocation basis for combined payments. Receipt Allocation Record (F05-B) records actual receipts. Itemised Service Schedule (F04-A) states scope. For instalments, the named beneficiary must be at least 18 on the application date, complete the required health check and receive written company approval. There is no upper age limit and no customer medical report is required. Approval in the Instalment Eligibility Record (F11) must be valid when the first instalment or advance arrives. Funds received while approval is invalid are handled under the Scheduled Service Refund Policy (P01-B) and do not confirm the booking. No mandatory health check applies to full payment.\n4. Extras. New items, different routes or venues and additional costs require written acceptance in advance. Naming a service partner does not release the company from confirmed obligations."
    },
    {
      "id": "G01-2",
      "title": "Domestic Pre-Booking Service Agreement (G01) · part 2 of 3 · Service agreement — term, instructions and insurance",
      "text": "Renewal and independent insurance apply only where elected and recorded in writing.\n5. Term, renewal and default. Use matching start and end dates and times in Quotation and Payment Schedule (F05) and Written Booking Confirmation (F12), in Indian Standard Time. Record death during the term reported later, rites falling after it, and the notice and cure procedure in Service Selection (F04), Quotation and Payment Schedule (F05) and Cancellation and Grievance Terms (F17). Approve renewal and the old balance separately under the Renewal and Unused Advance Policy (P03) and Renewal and Consent (F13). No automatic forfeiture or carry-forward.\n6. Family contacts and lawful instructions. The company will seek to honour valid Preferences and Consent (F02) and Family Contact and Privacy Consent (F03). A family contact is not a refund nominee. Special cremation refunds require a separate written nomination by the booking holder and Finance verification. Check notification, proof, authority and release separately.\n7. Activation, handover and other cities. Record notice in Death Notification and Service Activation (F07). Record local cremation, transfer of remains or transfer of ashes, instruction-giver, release and charges in Authority and Transport Order (F15). Do not act irreversibly during a dispute or official hold. Explain available safe alternatives and known costs.\n8. Insurance and death-related instalment waiver. Services and independent insurance are separate. Record insurance, if applicable, using authorised insurer documents and Insurance Referral and Documentation (F06), Schedule E. Choose the correct Instalment, Default and Waiver Policy (P06) path. Align waiver, grace period, evidence and scope in the payment and cancellation schedules. Do not impose new eligibility conditions or independent insurance on existing confirmed agreements."
    },
    {
      "id": "G01-3",
      "title": "Domestic Pre-Booking Service Agreement (G01) · part 3 of 3 · Service agreement — refunds, data and signatures",
      "text": "Policy effective 1 December 2026. Complete the applicable schedules, terms and payment details before signing.\n9. Changes, cancellation and refunds. Give a written, itemised calculation using the applicable policy and Receipt Allocation Record (F05-B). When first notified of the beneficiary's death only after cremation has taken place under other arrangements and Bharat Organic Expo did not provide the service, apply the Special Cremation Refund Policy (P07) if accepted in writing. Deduct a one-time 10% only from the eligible amount actually received for the unused cremation component. Account for prior refunds and pay the remainder to the verified written nominee. Statutory rights remain.\n10. Data and separate permission. Use secure records only for necessary service, payment and lawful checks. Give the Privacy Policy (P02). Separate health notice and consent under Health Check Notice (P04) and Instalment Eligibility Record (F11) apply only to instalments. Record the Renewal and Unused Advance Policy (P03) version in the payment or renewal schedule. Do not infer permission for photographs, recording, broadcasting or promotional use. Use Private Recording Consent (F14) and, where applicable, separate Public Media Consent (F18).\n11. Grievances and acknowledgement. The company gives the official complaints channel and review route. The parties acknowledge receiving the applicable scope, price, term and attachments. Where the special refund applies, the customer receives the policy and nomination copy and accepts the term in Cancellation and Grievance Terms (F17). Attach separate-payer consent when applicable. Statutory rights are unaffected."
    },
    {
      "id": "who-can-book",
      "title": "Who can book?",
      "text": "Customer or situation | What applies\nAn adult planning for themself | May choose arrangements to fit tradition, location, budget and family contacts. An enquiry needs no booking. The person signing must be at least 18 and authorised.\nParent, spouse or another family member | An adult relative can enquire or pay. Check the beneficiary's consent or lawful representation before recording preferences or health data.\nSenior citizen and caregiver | Older adults may apply for instalments. There is no upper age limit. Explain the health check and written approval for instalments and verify the signatory’s capacity and authority.\nNon-Resident Indian (NRI) or relative in another city | May arrange or pay for an authorised Indian location. Confirm availability, local contact and remote approval in writing.\nA family booking one rite | Ash immersion, Pind Daan, Tarpan, thirteenth-day rites, Shradh or first death anniversary may be booked separately. Record immediate or scheduled services for a deceased person as a separate order.\nAuthorised representative or payer | Check the role and scope of authority. Paying conveys no automatic right to instruct, receive remains or ashes, or claim insurance.\nInstalments: the beneficiary must be 18 or older on the application date, with no upper age limit. A registered medical practitioner must complete the health check. Written company approval is required before the first instalment. The customer does not submit a medical report.\nNo mandatory health check for full payment. If minor status, representation, capacity or family authority is unclear, record only the enquiry and seek verified review. See Instalment Eligibility and Indian Contract Act, section 11."
    },
    {
      "id": "docs-before",
      "title": "What to collect before booking or payment",
      "text": "Stage | Evidence or record\nGeneral enquiry | Name, contact, service city, beneficiary and service on Pre-Booking Application (F01). Identify separate payer. Do not request identity copies or proof of death at this stage.\nParties and authority | Check acceptable identity as needed. Verify beneficiary consent or authority if a relative or representative acts. Use Preferences and Consent (F02) and Separate Payer Consent (F16) as applicable.\nAge, instalments only | Reliable date-of-birth proof such as birth certificate, passport or approved alternative. Save full number or copy only if necessary.\nHealth check, instalments only | Obtain separate consent. Record only the practitioner’s eligibility status in the Instalment Eligibility Record (F11). Do not ask the customer for a medical report or fitness certificate. Issue Written Eligibility Decision (F11-A) before first payment.\nCustomer signatures | Service Agreement (G01), service and price schedules, and Cancellation and Grievance Terms (F17). Give Special Cremation Refund Policy (P07) and obtain Nomination and Claim Form (F09-A) and Separate Payer Consent (F16) when applicable.\nVerified payment and confirmation | Issue receipt and Written Booking Confirmation (F12). Distinguish bill recipient, payer and beneficiary.\nDo not make Aadhaar the only acceptable identification. Do not request banking passwords, Personal Identification Numbers (PINs), One-Time Passwords (OTPs) or full card details.\nUse the published Ghaziabad head office on branded forms and verify the registered office, Corporate Identity Number (CIN) and authorised officer for the agreement."
    },
    {
      "id": "docs-after",
      "title": "What to collect after death",
      "text": "Notification, proof of death, present authority to instruct and release or venue permission are four separate checks.\nSituation | Evidence or record\nFirst activation contact | Booking details, identity match, place and time of death, informant and callback. Record notification and activation decision separately in Death Notification and Service Activation (F07).\nHospital death | Accepted hospital evidence and hospital or mortuary release. Civil death certificate is separate. Follow the applicable venue or authority requirements.\nHome or care-setting death | Obtain evidence from a practitioner or competent authority as required locally. Bharat Organic Expo does not declare death or certify its cause.\nAccident, police or medico-legal case | Follow investigating authority or hospital directions. Obtain applicable written release and permissions; record police or post-mortem references if needed. No irreversible action while held.\nCremation or transfer order | Verify the instruction-giver, authority, release, venue or carrier papers, route, destination, costs and receiving person. Obtain written approval in Authority and Transport Order (F15).\nCivil certificate or insurance claim | When later needed, check registrar certificate, claimant authority and the institution's forms. Use Documentation and Claim Assistance (F08) for limited administrative help.\nA family contact does not prove authority, custody, succession or claim rights. Escalate disputes immediately. Distinguish sighting, verification and official submission of originals. Record custody, date and return receipt if taking an original."
    },
    {
      "id": "signatures",
      "title": "Who signs what?",
      "text": "Stage | Signatories and records\nApplication | Applicant signs Pre-Booking Application (F01). Beneficiary or verified representative signs Preferences and Consent (F02). The person giving contact or privacy permission signs Family Contact and Privacy Consent (F03); specify what may be shared.\nBefore confirmation | Customer and company accept Service Agreement (G01), service and price schedules and Cancellation and Grievance Terms (F17). For applicable special refunds, the booking holder and company sign Nomination and Claim Form (F09-A), and the customer gets a dated copy of the Special Cremation Refund Policy (P07).\nInstalments and independent insurance | Beneficiary or representative gives separate consent in Instalment Eligibility Record (F11). Retain the practitioner’s eligibility status and written company decision, without clinical documents. Insurance Referral and Documentation (F06) and insurer papers only where there is real independent cover.\nSeparate payer or media option | Payer and customer as applicable sign Separate Payer Consent (F16). Use Private Recording Consent (F14) for chosen private recording only. Public Media Consent (F18) is separate.\nDeath and delivery | Informant or authority signs Death Notification and Service Activation (F07) where applicable. Verified instruction-giver and company sign Authority and Transport Order (F15). Rights holder or claimant signs Documentation and Claim Assistance (F08) only if requested.\nChange, renewal or completion | Requester and approver sign Change, Cancellation or Refund (F09). Customer and company sign Renewal and Consent (F13) only if agreed. Customer or authorised recipient and company sign Completion and Handover (F10). Company issues Written Booking Confirmation (F12).\nUse paper or an approved electronic method. Record names, roles, timestamp, signature or verified acceptance, versions and copy recipient. Confirm stamping, witness or special execution requirements as applicable. Never obtain signatures on incomplete price, scope, city, term or refund pages. Do not preselect optional permissions."
    },
    {
      "id": "customer-pack",
      "title": "Which copy goes to the customer?",
      "text": "When | What to give\nAfter first conversation | Enquiry reference, service overview and next steps. No confirmation claim.\nBefore acceptance and payment | Versioned agreement, service and price schedules and Cancellation and Grievance Terms (F17). Where applicable, Special Cremation Refund Policy (P07) and Nomination and Claim Form (F09-A). Identify inclusions, external costs, tax and validity.\nInstalment application | Minimum age, health-check process, fees, health notice and Written Eligibility Decision (F11-A). No medical report is to be submitted. Send the decision only to the beneficiary or authorised person through an appropriate channel.\nConfirmed booking | Written Booking Confirmation (F12), receipt, signed agreement and applicable schedules. Include special-refund policy and nomination references if applicable. Share only permitted information with family contacts.\nAfter death, change or completion | Revised quote or order, activation reference, itemised refund or handover evidence as applicable.\nRenewal | New term, charge basis, treatment of unused advance and express new consent. Do not overwrite the accepted prior version.\nKeep version, issuer, signatory, date and time, secure channel and evidence of receipt. Do not send the internal master, detailed clinical data or an independent claimant's papers in the customer pack."
    },
    {
      "id": "saumya-rules",
      "title": "What Organic Mitra can say and when to hand off",
      "text": "Identify whether the visitor wants information, advance planning, help with an existing booking or urgent assistance. In ordinary conversation, use the visitor's name with “ji” once known. Pass urgent death, hospital or vehicle needs straight to Duty before detailed sales or document questions.\nContext | Organic Mitra rule\nPublic information | Use approved public coverage, pricing, policy and availability. Say “I'll ask the team to confirm” when uncertain.\nInternal examples | Do not disclose training prices, fictional quotes or unapproved insurance. Use the dated terms applicable to that customer.\nExisting customer | Verify identity and authority through an approved channel. Preserve terms accepted for the old booking.\nSensitive case | Hand off death, holds, disputes, claims, refunds and payment checks. Do not collect identity papers, bank details, Personal Identification Numbers (PINs), One-Time Passwords (OTPs), clinical data or death certificates in open chat.\nUnknown or unverified | Do not guess availability, price, waiver, claim outcome or appointment. Do not say “confirmed” without written confirmation.\nSaumya does not issue an official payment demand, decide insurance or a family dispute, or declare death. This material supports training and approved deployment. It does not establish that website copy is live. Use public instalment copy. Do not request clinical documents or ask the customer to provide the health-check outcome."
    },
    {
      "id": "ready-answers",
      "title": "Ready answers for common customer questions",
      "text": "Question or intent | Suggested answer | Handoff\nMV-PLAN-01. Can I choose my services? | “Yes, ji. We can note vehicle, priest, materials, cremation and later rites. The team will confirm availability and provide a written quote.” | Consultation\nMV-URG-01. Someone has died. What do I do? | “Our condolences. Please tell me the city, callback number and booking number if available. I'll connect you to the duty team.” | Duty immediately\nMV-CITY-01. Delhi booking, death elsewhere. | “Transfer to Delhi is not automatic. The team will explain local arrangements, transfer or ashes options after checking authority and permissions.” | Domestic transfer\nMV-RATE-01. What is the price? | “It depends on scope, city, distance and facilities. The team will give approved prices and extras in writing.” | Pricing or providers\nMV-DOC-01. Can you obtain a certificate or settle a claim? | “We can guide you on documentation. The authority issues certificates and the insurer decides claims.” | Documentation or insurance\nMV-PAY-01. I sent money. Is it confirmed? | “Finance will verify payment. Your written booking confirmation and receipt confirm it.” | Finance\nMV-INS-01. Are unpaid instalments waived on death? | “We will check your accepted booking and any issued insurance separately. I cannot confirm the waiver without those checks.” | Agreement or insurer contact\nMV-RENEW-01. What will renewal cost? | “The team will check your term, agreed basis and any separate insurance premium and give the amount in writing.” | Renewal or Finance"
    },
    {
      "id": "examples",
      "title": "Choose the correct form for the situation",
      "text": "Situation | Correct handling\nDaughter plans for mother | Daughter is applicant in Pre-Booking Application (F01); mother is beneficiary and signs Preferences and Consent (F02). Use Separate Payer Consent (F16) if the daughter pays. For instalments, check the mother's age and health in Instalment Eligibility Record (F11).\nNon-Resident Indian (NRI) son pays for family | Record Indian service address and local authority in Service Selection (F04) and Preferences and Consent (F02). Use Separate Payer Consent (F16); verify feasibility of foreign payment or extras first.\nA 75-year-old wants to plan ahead | Age alone does not disqualify the applicant. Explain the usual health check and written approval for instalments. A medical report is not required. Full payment remains available without a mandatory health check.\nKnown date for the first death anniversary | Use a scheduled service order with Service Selection (F04) and Quotation and Payment Schedule (F05). Future-event health screening does not apply.\nDeath while application pending | Refer to urgent service. If no confirmed booking exists, offer a distinct immediate-service quote. Eligibility approval is not confirmation.\nConfirmed booking, death in another city | Log Death Notification and Service Activation (F07), verify authority and release, then record route, venue, cost and permissions in Authority and Transport Order (F15). Do not impose new eligibility retroactively.\nAsk first whether the customer is planning for themselves, a relative or a specific rite on a known date. See forms index."
    },
    {
      "id": "statuses",
      "title": "Application, approval, receipt and confirmation",
      "text": "Record | What it establishes\nApplication received | Application reference only. No payment acceptance, rate lock, reservation or confirmation.\nProvisional quote | Quote reference and version, validity, estimated or fixed items, extras and applicable terms.\nInstalment eligibility approved | Written eligibility decision. Accept the quotation and contract before first payment. Not a booking number.\nPayment receipt | Verified amount, date, payer, reference and items. A screenshot or bank message is not verification.\nBooking confirmed | Only after accepted agreement, applicable payment and written preconditions. Issue Written Booking Confirmation (F12) and booking reference.\nDeath notification or activation | Find booking, express condolences and check documents and authority. Notification is not activation.\nCustomer message: “[Name] ji, your written booking reference is [reference]. Your chosen services, terms and receipt are attached. Please quote this reference when contacting the team.”\nNew terms require clear customer acceptance. Retain the previously accepted version."
    },
    {
      "id": "instalments",
      "title": "Instalment eligibility and confirmation",
      "text": "Applies when the customer accepts the new terms in writing. Existing confirmed contracts remain governed by their accepted terms.\n37.1 Whose age is checked?\nThe named beneficiary must have completed 18 years on the application date. There is no upper age limit for the instalment plan. The age of a separate payer or contact does not determine the beneficiary’s eligibility. A dated service for a deceased person is a separate order and does not need this future-planning check.\n37.2 Mandatory health check and written approval\nA registered medical practitioner must assess the beneficiary against approved criteria. Explain criteria, timing and any fee in advance. With consent, the practitioner communicates only the eligibility status directly to the authorised team. Do not request a medical report, test results or a fitness certificate from the customer. Sales, the call centre and Organic Mitra do not make medical determinations. Do not collect an advance or first instalment before medical eligibility and written company approval, which must be valid when money arrives. Send the approved quote, agreement and schedule. Confirm only after clear acceptance, verified first payment and other applicable conditions.\nStatus | Next step\nEligible and approved in writing | Offer 6–12 interest-free instalments and the written schedule.\nCheck or review pending | Keep application pending. No payment link or booking reference.\nMinimum age or health-check criteria not met | Explain full payment if desired. No mandatory check applies to that option.\nExisting confirmed booking | Follow the accepted terms; no retrospective age or health restriction.\nEligibility does not guarantee health, life expectancy or insurance. The company's payment-plan decision and the insurer's decision are separate."
    },
    {
      "id": "website-wording",
      "title": "Customer wording for website and application",
      "text": "Pre-booking can be paid for in full or, subject to eligibility, in instalments. To apply for the instalment plan, the person for whom the services are being booked must be at least 18 on the application date. There is no upper age limit. This applies even if a family member applies or pays.\nA health check-up with a registered medical practitioner is mandatory for the instalment plan. We will explain the process beforehand. You do not need to submit a medical report or fitness certificate to Bharat Organic Expo. We will collect the first instalment only after Bharat Organic Expo issues written eligibility approval and while it remains valid. We will send you the decision and expiry date in writing. We will confirm the booking in writing only after the approved terms are accepted and the applicable payment is verified.\nIf the instalment plan is not approved, full-payment pre-booking remains an option. A health check-up is not mandatory for full-payment bookings.\nApplication acknowledgement\n☐ I have read and understood the age, health check-up and written approval requirements. I understand that submitting this application does not confirm a booking.\nLeave this checkbox unticked. Obtain health-data notice and separate consent in the Instalment Eligibility Record (F11). Align live web copy separately. Use this version for the revised English terms. Align the Hindi version before issuing a bilingual pack."
    },
    {
      "id": "health-check",
      "title": "Health check and beneficiary consent",
      "text": "Check | Rule\nWho consents | Beneficiary or a verified lawful representative, not automatically the paying or applying relative.\nBefore the check | State the approved criteria version, registered practitioner, channels and fees. Do not ask the customer to submit clinical documents.\nClinician’s eligibility status | With consent, the clinician tells the authorised team only whether criteria are met, not met or need review. The company issues a separate written decision.\nFirst instalment | Collect only with valid medical eligibility and written approval. Issue Written Eligibility Decision (F11-A), then confirm through Written Booking Confirmation (F12) after the contract and payment checks.\nCustomer declines or does not proceed | Do not process the instalment plan. Explain the full-payment route, for which no health check is required.\nIndependent insurance | The authorised insurer decides its eligibility and evidence. The internal health record is not insurance approval.\nCustomers can direct consent changes or questions to the authorised privacy contact. See Health Check Notice and internal eligibility form."
    },
    {
      "id": "application-to-confirmation",
      "title": "From application to written confirmation",
      "text": "Owner | Action\nOrganic Mitra or Sales | Record applicant and beneficiary separately. Explain the minimum age and health-check process. No upper age limit or customer medical report applies. Do not request Instalment Eligibility Record (F11) for full payment.\nEligibility team and practitioner | Verify age and obtain separate consent. Send secure route. Clinician applies approved criteria and communicates eligibility status directly to the authorised team. If status is pending, keep the application open.\nAuthorised reviewer | Verify minimum age, clinician’s status and policy version. Send Written Eligibility Decision (F11-A), expiry and next step, not the internal record.\nFinance and Booking | Match actual payment receipt timestamp in Indian Standard Time with approval validity. If pending, rejected or expired, disable payment link, record unallocated receipt if any, and do not issue a booking reference.\nCustomer replies and exceptions\nPending: “[Name] ji, your application is under review. Please do not pay yet. Our team will share the secure health-check process.”\nApproved: “[Name] ji, please check the validity date on your written eligibility decision and your quote. We will confirm after acceptance and payment verification.”\nNot approved: “[Name] ji, we can explain the full-payment option and give a written quote if you wish.”\nDeath during review: offer condolences and connect the urgent service team. Pending or eligibility-approved is not confirmed. Check accepted terms for any previously confirmed booking.\nFirst notice after cremation: verify death, cremation elsewhere, non-provision by Bharat Organic Expo, nomination and actual receipt. Finance issues the itemised one-time 10% fee and balance calculation. Discuss other agreed services separately.\nInvalid approval when funds arrive: acknowledge in writing that the booking was not confirmed. Record bank reference, actual payment time and eligibility validity in Change, Cancellation or Refund (F09). Return the full verified amount through the original channel without deduction. Process approved refund within 7–10 working days or a shorter applicable period. Reallocate only before refund initiation, with renewed valid approval, payer's written consent and Finance verification. Do not delay awaiting renewed approval. See Scheduled Service Refund Policy.\nRecord applicable dates and versions in Service Agreement (G01), Part 3"
    },
    {
      "id": "schedules",
      "title": "Schedules to attach to the agreement",
      "text": "Schedule | Contents\nA. Service and location | Service Selection (F04) and Itemised Service Schedule (F04-A): quantity, city, venue, timing, fallback, inclusions, exclusions and treatment of later rites.\nB. Price, term and instalments | Quotation and Payment Schedule (F05) and Itemised Pricing Schedule (F05-A): charges, taxes, now due and balance, term, due dates, default and approved renewal. Use Receipt Allocation Record (F05-B) and record valid instalment approval where applicable.\nC. Preferences and contacts | Preferences and Consent (F02) and Family Contact and Privacy Consent (F03): wishes, contact purposes and disclosure limits.\nD. Cancellation and complaints | Cancellation and Grievance Terms (F17), applicable policies, receipt and acceptance of Special Cremation Refund Policy (P07), Nomination and Claim Form (F09-A), and consent of any separate payer (F16).\nE. Independent insurance, if any | Insurance Referral and Documentation (F06) and genuine insurer proposal or issued policy, term, premium and claims. Otherwise mark not applicable.\nF. Privacy and data | Privacy Policy (P02) and consent. Health Check Notice (P04), internal Instalment Eligibility Record (F11) and customer Written Eligibility Decision (F11-A) only for instalments. Private and public recording consents separately as applicable.\nGive terms in a language the customer understands. Identify the accepted version and agreed controlling text where translated. Give each party a copy. Apply only an approved and accepted version of renewal, insurance or waiver.\nPublished cancellation reference for older confirmed contracts: before death or activation, cancellation within 30 days without service gives a full refund except separately disclosed and accepted non-refundable commitments. After 30 days the public rule deducts 10% of actual payments. Used services and post-activation cancellations differ. Record the applicable accepted version. Published refund policy"
    },
    {
      "id": "F01",
      "title": "Pre-Booking Application (F01) · Pre-booking application",
      "text": "Initial adult enquiry only. This is not a payment receipt or a booking confirmation.\nApplicant and contact\nBeneficiary and service\nDeclaration and acceptance\nI am aged 18 or older and make this request for myself or under verified authority. The information is accurate to the best of my knowledge. I consent to contact for this enquiry. The application is not a confirmed booking."
    },
    {
      "id": "F02",
      "title": "Preferences and Consent (F02) · Beneficiary consent and service preferences",
      "text": "Family agreement is not the same as legal authority to represent.\nPreferred arrangements\nDeclaration and acceptance\nThese preferences do not create a will, succession right, insurance nomination or right to receive remains after death. Delivery depends on the written service selection, lawful instructions at the time and availability."
    },
    {
      "id": "F03",
      "title": "Family Contact and Privacy Consent (F03) · Family contact and privacy consent",
      "text": "Service-update contacts only. This does not constitute a legal or insurance nomination.\nSeparate choices — do not preselect\nDeclaration and acceptance\nI have seen the Privacy Policy (P02). Share service information only for the stated purposes and with permitted people. This does not allow promotional use, photographs, livestreaming, medical disclosure or payment of a refund. Obtain separate authority where applicable."
    },
    {
      "id": "F04",
      "title": "Service Selection (F04) · Service selection and scope",
      "text": "Use Itemised Service Schedule (F04-A) for the detailed signed list.\nSelected services\nDeclaration and acceptance\nI have reviewed and received the Itemised Service Schedule (F04-A). Oral requests, new routes and additional provider costs are not part of this order without revised acceptance. Record any later rite that may fall outside the term."
    },
    {
      "id": "F05",
      "title": "Quotation and Payment Schedule (F05) · Itemised quotation and payment schedule",
      "text": "Attach Itemised Pricing Schedule (F05-A). Written instalment approval must remain valid when the first payment is received.\nInstalment due dates\nDeclaration and acceptance\nI accept the attached service, pricing and cancellation terms and this schedule. Any insurance premium is separate. Written booking confirmation will be issued separately."
    },
    {
      "id": "F06",
      "title": "Insurance Referral and Documentation (F06) · Insurance referral and documentation",
      "text": "Only if an approved separate option actually exists. This is not a proposal, policy or claim form.\nLimited permission\nDeclaration and acceptance\nI authorise only the referral or paperwork assistance recorded here. This signature approves no cover or claim. Health information goes only to the insurer's authorised channel. Service instalment eligibility, insurance and claims are separate."
    },
    {
      "id": "F07",
      "title": "Death Notification and Service Activation (F07) · Death notification and service activation",
      "text": "Record notice first. Do not activate until evidence and lawful instructions are verified.\nVerification and decision\nDeclaration and acceptance\nProviding notice gives me no automatic right to decide or take custody of remains or ashes. Additional cost requires separate written approval. No irreversible work during an official hold or dispute."
    },
    {
      "id": "F08",
      "title": "Documentation and Claim Assistance (F08) · Documentation and claim assistance",
      "text": "Administrative help only. Verify the institution's forms and actual authority separately.\nDeclaration and acceptance\nI allow the documents to be used only for the stated purpose. This does not authorise collection of money, succession decisions or claim approval. No passwords, Personal Identification Numbers (PINs) or One-Time Passwords (OTPs) will be collected."
    },
    {
      "id": "F09",
      "title": "Change, Cancellation or Refund (F09) · Change, cancellation or refund request",
      "text": "Record the request and financial decision separately. Give the itemised decision in writing.\nCompany calculation\nDeclaration and acceptance\nThe company will give reasons, calculation and decision in writing. Record an initial payment made during invalid instalment approval separately under Scheduled Service Refund Policy (P01-B). Statutory rights remain."
    },
    {
      "id": "F10",
      "title": "Completion and Handover (F10) · Completion and handover",
      "text": "Keep service completion separate from actual delivery of materials, ashes or documents.\nDeclaration and acceptance\nMy signature records receipt of the listed services or handover. It does not extinguish complaints, disputed charges, outstanding services or statutory rights. If signature is unavailable, retain separate objective delivery evidence."
    },
    {
      "id": "F12",
      "title": "Written Booking Confirmation (F12) · Written booking confirmation",
      "text": "Issued by the company. Eligibility approval or a receipt alone does not confirm booking.\nDocuments delivered\nDeclaration and acceptance\nThe company confirms the scope and applicable documents above. Acknowledging receipt does not amend the contract or waive rights."
    },
    {
      "id": "F13",
      "title": "Renewal and Consent (F13) · Annual renewal and fresh consent",
      "text": "Settlement of earlier funds\nDeclaration and acceptance\nI have reviewed the new term, price and accounting for past payments. Unused funds are settled separately. This consent does not permit automatic debit, automatic carry-over or insurance renewal. The applicable confirmation and receipt will be issued separately."
    },
    {
      "id": "F14",
      "title": "Private Recording Consent (F14) · Photography, video and private livestream",
      "text": "Separate from essential service consent. Private permission does not permit promotion.\nDeclaration and acceptance\nI choose only the uses stated. Refusing does not affect the core service. Respect others' privacy and venue rules. Promotion, public posting or social media requires separate written permission."
    },
    {
      "id": "F15",
      "title": "Authority and Transport Order (F15) · Final instructions, authority and transport order",
      "text": "This form is not a hospital, police or carrier clearance.\nDeclaration and acceptance\nI confirm these instructions and additional costs. They do not override authority requirements or other lawful claims. The company will not act irreversibly during a dispute or hold."
    },
    {
      "id": "F16",
      "title": "Separate Payer Consent (F16) · Separate payer and refund authority",
      "text": "Refund if due\nDeclaration and acceptance\nAs separate payer, I consent to payment to the identified payee for the refund selected and accepted in writing. For Special Cremation Refund Policy (P07) claims, verify nomination and payment authority. Payment creates no right to instruct, receive custody or claim insurance. Submit bank details only through a secure channel."
    },
    {
      "id": "F17",
      "title": "Cancellation and Grievance Terms (F17) · Cancellation, settlement and complaint terms",
      "text": "Provide the applicable copy before payment and record delivery.\nDeclaration and acceptance\nI received the applicable cancellation, renewal, grievance and instalment terms. If Special Cremation Refund Policy (P07) applies, I received it, read the one-time 10% fee and accept payment in accordance with the verified written nomination. Separate Payer Consent (F16) is attached where applicable. Statutory rights remain."
    },
    {
      "id": "F18",
      "title": "Public Media Consent (F18) · Separate public media and promotion consent",
      "text": "Declaration and acceptance\nI may decline without affecting service. I permit only the purpose, content, platforms and duration stated above. Obtain fresh consent for other use and separate permission from other identifiable people where required."
    },
    {
      "id": "P01-A",
      "title": "Pre-Booking Refund Policy (P01-A) · Pre-booking cancellation and refunds",
      "text": "The table summarises the general published cancellation rules. The separately agreed exception for the written refund nominee appears after the table.\nSituation | Published general rule\nSubmit a request | Use official booking contact. Give the booking reference, payer, receipt and cancelled item. We will confirm receipt, case reference and next step in writing.\nWithin 30 days of confirmation | Before the beneficiary's death or activation, and if no service has started, return the amount received less any separately disclosed, accepted non-refundable provider commitment, where applicable.\nAfter 30 days; no service used | Deduct 10% of money paid and refund 90%, not based on the total package price. Document any approved external commitment separately.\nSome services used | Deduct the agreed value of delivered items, then 10% of the remaining payments. No future instalments become due due to cancellation. Deduct a previously accepted external cost only once, where applicable.\nScheduled service cancelled after death | Use the normal time bands for customer cancellation, on payments for the cancelled item. Check allocation and actual receipts under Itemised Pricing Schedule (F05-A) and Receipt Allocation Record (F05-B). Do not reclaim waived future instalments.\nExpiry is not cancellation | Reconcile unused advances under the applicable agreement and Renewal and Unused Advance Policy (P03).\nGeneral example: ₹24,000 received less ₹4,000 for used services leaves ₹20,000. Deducting ₹2,000 leaves ₹18,000 before any separately approved, evidenced external commitment.\nSeparate written exception — Special Cremation Refund Policy (P07)\nIf first notified after cremation has taken place under other arrangements and Bharat Organic Expo did not provide the service, deduct a one-time 10% from eligible actual receipts for that unused item and pay the balance to the verified written nominee. Apply only to bookings where this term was accepted in writing. See full exception and calculation.\nRecord accepted policy version in Cancellation and Grievance Terms (F17) and calculations in Change, Cancellation or Refund (F09). Never deduct the same expense twice or more than receipts. See published general policy, sections 5–7."
    },
    {
      "id": "P01-B",
      "title": "Scheduled Service Refund Policy (P01-B) · Scheduled service cancellation, changes and refunds",
      "text": "For early pre-booking cancellation, see Pre-Booking Refund Policy (P01-A).\nNotice or situation | Rule\n48 hours or more | Deduct 25%; refund 75%.\n24 hours to less than 48 hours | Deduct 50%; refund 50%.\nLess than 24 hours | Deduct 100%; no refund. Explain before payment for urgent short-notice bookings.\nMeasure time and affected payments | From receipt through the official channel to scheduled start in service location time. Apply only to payments for the cancelled item. Reconcile combined funds through Receipt Allocation Record (F05-B).\nChanges or service already started | Obtain written consent for new date, city, provider or cost. Itemise delivered work, previously disclosed and accepted commitments and refund separately.\nCompany cancels or cannot deliver; overpayment | Do not apply customer-cancellation deductions for undelivered items. Verify and correct duplicate or excess payments. Statutory remedies remain.\nRefund timing and recipient | Process approved refunds within 7–10 working days or a legally required shorter period. Normally return to the verified original payer or channel. Bank posting may take longer. Give transfer reference.\nFirst money received without valid approval | Not a cancellation under the new instalment plan effective 1 December 2026. Keep unallocated. Verify receipt, record Change, Cancellation or Refund (F09), acknowledge and give written due date. Refund verified amount in full through original channel, without deduction. Same processing timeline applies.\nRecord receipt time, category, accepted costs, itemised deduction, amount, approver, original payment reference and return evidence in Change, Cancellation or Refund (F09).\nReallocation is only an option before refund initiation, with fresh valid written approval, separate written payer consent and Finance verification. Post from the adjustment date, link the original receipt, avoid duplicate accounting and do not backdate activation. Continue an initiated refund; never delay it to await approval.\nRequest a written calculation or review under Grievance Policy (P05). See published policy, sections 4 and 6–8."
    },
    {
      "id": "P02",
      "title": "Privacy Policy (P02) · Privacy policy for Indian pre-booking",
      "text": "Give this notice with Family Contact and Privacy Consent (F03) and any applicable health or private or public recording consent forms.\nTopic | Rule\nWho and why | The company processes Indian booking data, only as necessary for enquiries, quotation, booking, delivery, payments, refund, complaints and required legal records.\nData by stage | Enquiry: name, contact, city and need. Booking: beneficiary, lawful instructions, services and payment references. Proof of identity, death or other evidence only where the stage and purpose require it.\nLimited disclosure | Give authorised employees and partners only necessary data. Share with hospitals, venues, carriers or authorities as required for the purpose. Explain lawful basis and protections before any overseas sharing.\nHealth | Use the separate Health Check Notice (P04) and Instalment Eligibility Record (F11) for instalments. With consent, record only the eligibility status communicated by the practitioner. Do not request or retain clinical documents. Share the status only as authorised or legally required.\nSecurity and retention | Role-based access, secure transfer and authorised records. Follow approved service, financial, complaint and statutory retention schedules. Securely delete or anonymise when no longer needed, subject to holds. Never collect Personal Identification Numbers (PINs), One-Time Passwords (OTPs) or bank passwords.\nChoices and requests | Individuals may request confirmation or correction, withdraw optional consent, or request deletion where appropriate. Explain record obligations and service consequences. Marketing and public media require separate consent.\nPrivacy contact: Vijay Sharma, Director, +91 96549 00525. Use official privacy channels. Use the secure eligibility channel for any status enquiry.\nGive a copy. Record version, date, acceptance and contact permissions in Family Contact and Privacy Consent (F03). Legal reviews publication against applicable commencement dates. See phased commencement notice."
    },
    {
      "id": "P03",
      "title": "Renewal and Unused Advance Policy (P03) · Renewal, term and unused advance",
      "text": "For eligible new Indian bookings accepted in writing.\nSituation | Treatment\nTerm | 12 months. Set exact start and end in Indian Standard Time in the Quotation and Payment Schedule (F05) before payment and repeat in Written Booking Confirmation (F12). A quote or eligibility decision does not start the term.\nRenewal is optional | Customer may accept or decline. No auto-renewal, automatic debit or carry-over without consent. Use Renewal and Consent (F13) for new term and scope.\n5% charge basis | Original approved company-service value in the written schedule, before tax. Exclude third-party and government fees, extras and independent premiums. ₹30,000 gives ₹1,500 plus applicable tax.\nWhat renewal buys | Specify actual new-period work such as preference or contact updates, revised plan or newly agreed arrangements. Apply revised price and scope only with fresh consent.\nUnused funds at expiry | With no valid activation pending, itemise agreed delivered work and evidenced, previously approved unavoidable costs where applicable. Return unused balance to original payer. Do not make the 10% fee or future instalments automatically due solely because of expiry. Give written refund due date and process approved refund within 7–10 working days or an applicable shorter time.\nDeath in term, notice later | Verify actual date, agreed terms and valid evidence. Do not refuse automatically because notice was late. Escalate time-sensitive cases to Duty.\nAnniversary or rites after term | If lawfully activated and a later rite was included in Service Selection (F04) and Itemised Service Schedule (F04-A), arrange under that written term. Do not require renewal solely for that reason.\nConfirm advance exceptions, adjustments against genuine services and refund timing with Legal and Finance. A 12-month term or 5% fee does not permit indefinite holding of advances. No retrospective changes, new 5% charges on older contracts, or charge without acceptance of the new term. See company deposit rules."
    },
    {
      "id": "P04",
      "title": "Health Check Notice (P04) · Health check notice and limited data",
      "text": "Give to the beneficiary or verified lawful representative before signing Instalment Eligibility Record (F11).\nTopic | Rule\nWho requires a check | Beneficiary at least 18 on the application date; no upper age limit. A registered medical practitioner must conduct the instalment check. No check for full payment.\nBefore assessment | Disclose approved criteria version, clinician or channel, how eligibility status is shared, assessment fee if any and payee. Keep the fee separate from the first instalment.\nWhat we record | Age verification reference, practitioner and registration, assessment date and eligibility status: criteria met, not met or review required. No customer medical report, test results, diagnosis or fitness certificate is requested or retained.\nWho can see it | Clinician's files remain on their secure system. With consent, the authorised team receives only eligibility status directly from the practitioner. Finance and Service see only decision status and valid reference. Independent insurance has its own authorised channel.\nOutcome and validity | Record protocol version, status receipt date and validity in Instalment Eligibility Record (F11). Record written decision and exact expiry there and on the customer Written Eligibility Decision (F11-A). Do not issue a decision without protocol or expiry. Observe the approved medical and Finance or Legal periods.\nConsent and review | Refusal, withdrawal or incomplete outcome may keep the application pending or close it. Explain secure review, corrections and full-payment route. No first instalment while decision pending, expired or invalid. If received, refund without deduction under Scheduled Service Refund Policy (P01-B).\nRetention | Rejected or withdrawn applications: no more than 90 days from closure. Active bookings: retain minimal outcome only as needed for eligibility or booking, and, if review requires, up to 12 months after closure. Delete sooner when enough. Document legal holds or disputes and review dates. Disclose authorised period before collecting.\nContact the authorised Privacy Policy channel for questions or correction. Do not accept clinical documents through sales or service channels. Use criteria and review procedures approved by the registered medical lead. A result is not a guarantee of health, a service claim or insurance. Public privacy notice"
    },
    {
      "id": "P05",
      "title": "Grievance Policy (P05) · Complaints, review and customer support",
      "text": "Topic | Procedure\nOfficial contacts | For urgent service contact the coordinator or +91 92201 47229. Grievance officer: Vijay Sharma, Director, +91 96549 00525. Use the official grievance policy and channels.\nInformation to include | Name, callback, date and place of service, problem, desired outcome, booking reference or receipt if available. Do not reject for want of a booking reference. Ask only for necessary evidence.\nAcknowledgement and resolution | Company policy provides acknowledgement or reference within 48 hours and redress within one month of receipt, or within a shorter applicable period. Escalate an urgent interruption to Duty immediately.\nWritten response | State facts, itemised amounts where needed, remedy, owner and review route. Process approved refunds under the applicable Refund Policy (P01).\nFurther review | Customer may request review on the same reference or go to a competent consumer authority. The internal process does not remove statutory rights.\nPrivacy | Use complaint data only for response, evidence and legal need. Verify authority before disclosure. Complaining does not reduce service rights.\nRecord current official details in Service Agreement (G01) and Cancellation and Grievance Terms (F17). Link refund communications via Change, Cancellation or Refund (F09) and preserve acknowledgement, dates and response. Check applicable e-commerce rules against the notice in force on the relevant date.\nNational Consumer Helpline • Consumer rules Gazette"
    },
    {
      "id": "P06",
      "title": "Instalment, Default and Waiver Policy (P06) · Instalments, default and death-related waiver",
      "text": "Identify the path and version on every quote.\nPath or situation | Treatment\nA. Existing confirmed booking | Follow its accepted contract and applicable published terms for confirmed service and waiver. Lack of separate insurance alone does not deny waiver. Do not impose age or health rules retrospectively.\nA. Missed instalment | Where published terms apply, issue written reminder and give 30 days to cure. A missed payment alone does not automatically cancel the booking or agreed waiver.\nB. Eligible booking accepting the new plan in writing | Waive remaining service instalments when the named beneficiary dies. Record 6–12 interest-free instalments, 30-day cure, minimum age 18 and the health-check approval process in that agreement. No upper age limit or customer medical report applies.\nB. Recording the benefit | Use identical wording in Service Agreement (G01), Quotation and Payment Schedule (F05) and Cancellation and Grievance Terms (F17). Define event, covered confirmed items, qualifying unpaid amounts, evidence, cure, extras and pending review. Do not start collection against blank or inconsistent terms.\nSeparate insurance | Service waiver is not insurance. Record any real policy and conditions in Insurance Referral and Documentation (F06) and insurer documents. Check claim and service rights separately.\nDeath notification | Use Death Notification and Service Activation (F07) and verify confirmed booking. An application, quote or approval alone is not a booking. When first notified after cremation elsewhere, check Special Cremation Refund Policy (P07). Coordinate confirmed service under the accepted terms promptly.\nTell the family the team will confirm applicable amounts and services in writing. Preserve accepted old terms. Align website, rates, schedules, training and confirmation to the released version. See published terms, section 4 and payments policy, section 3."
    },
    {
      "id": "F04-A",
      "title": "Itemised Service Schedule (F04-A) · Itemised service, quantities, limits and location",
      "text": "For continuation pages, repeat schedule version, page number and acceptance.\nDeclaration and acceptance\nI have read this sheet's items, limits, timings and exclusions. A different venue, cost or new service needs separate written acceptance."
    },
    {
      "id": "F05-A",
      "title": "Itemised Pricing Schedule (F05-A) · Itemised pricing, tax, discounts and total",
      "text": "Match items to Itemised Service Schedule (F04-A). Separately price the cremation component in an applicable package before payment. Separate other rites, applicable tax and external charges.\nDeclaration and acceptance\nI accept the items, total and allocation method recorded here. The Receipt Allocation Record (F05-B) reconciles actual receipts. Apply taxes and separately listed external costs as agreed. Booking is confirmed separately on Written Booking Confirmation (F12)."
    },
    {
      "id": "F11-A",
      "title": "Written Eligibility Decision (F11-A) · Written instalment eligibility decision",
      "text": "This is an eligibility notice, not a booking or insurance confirmation. No health details.\nApproved | Review the quote and instalment schedule. The first instalment can be accepted only within validity. Written Booking Confirmation (F12) follows verified payment and other conditions.\nPending | Do not send the first instalment or advance. Follow the stated next step or review procedure.\nNot approved or expired | Do not pay. A payment already sent does not confirm a booking. Finance will explain return without deductions under Scheduled Service Refund Policy (P01-B). Ask the official contact about new approval or full payment.\nThis is not proof of health, medical findings or cover. Do not attach the internal Instalment Eligibility Record (F11)."
    },
    {
      "id": "P07",
      "title": "Special Cremation Refund Policy (P07) · Refund when first notified after cremation",
      "text": "Give the policy before payment and record written acceptance in Cancellation and Grievance Terms (F17). The fee does not apply automatically to previously accepted contracts.\nTopic | Rule\nWhen it applies | The named beneficiary of a confirmed package has died, Bharat Organic Expo is first notified only after cremation has taken place under other arrangements, and Bharat Organic Expo did not provide the eligible cremation service.\nHow much | Deduct a one-time 10% only from the eligible amount actually received for the unused cremation item. Subtract refunds already paid and return the balance. Do not charge against the whole package, other rites or outstanding instalments. Example: ₹20,000 eligible payments gives a ₹2,000 fee and ₹18,000 total refund. If ₹5,000 has already been refunded, ₹13,000 remains payable.\nWho receives it | Verify the identity and bank account of the person previously nominated in writing. Where the payer differs, verify their separate written consent (F16). If nomination is missing or disputed, Finance and Legal review entitlement.\nEvidence and timing | Match acceptable evidence of death, available cremation evidence or an accepted substitute, booking receipt, written nomination and service records. Finance gives a written calculation. Process approved refunds normally in 7–10 working days or a shorter applicable period.\nOther items and rights | Exclude other used services, remaining ashes or ritual items, and waived future instalments. Statutory rights and applicable remedies for company failure to deliver are unaffected.\nNomination and Claim Form • general pre-booking policy • website publication wording"
    },
    {
      "id": "F09-A",
      "title": "Nomination and Claim Form (F09-A) · Written refund nomination and claim record",
      "text": "Complete Part 1 at booking. Finance completes Part 2 after first notice following cremation. Use a secure channel for bank details.\nPart 1 — nomination at booking\nDeclaration and acceptance\nI nominate the person identified above to receive the applicable special cremation refund for this booking. This nomination does not decide rights to property, insurance or other services.\nPart 2 — Finance claim review\nSpecial Cremation Refund Policy"
    },
    {
      "id": "website-refund",
      "title": "Website wording · Website wording — refund for unused cremation",
      "text": "For the Payment, Cancellation and Refund Policy page. Cross-link this exception from the general post-death cancellation clause in the Terms and Conditions. Do not treat this master as a publication record.\nIf the beneficiary of a confirmed pre-booking dies and Bharat Organic Expo is first notified only after cremation has taken place under other arrangements, we deduct a one-time 10% fee only from the eligible amount actually paid for the unused cremation service. After accounting for any amount already returned, we pay the balance to the booking holder's written nominee, subject to identity and payment authority checks. The fee does not apply to the full package, other rites or outstanding instalments.\nTo claim, contact your official booking channel with the booking reference, valid proof of death, available cremation evidence or an accepted alternative, and nomination details. We verify written authorisation if the payer is different. Approved refunds are normally processed within 7–10 working days or any shorter period required by law. This exception applies only to bookings where the term was accepted in writing. Statutory rights are unaffected.\nSpecial Cremation Refund Policy • Nomination and Claim Form"
    }
  ],
};

export type PreBookingAnswer = {
  id: string;
  category: string;
  question: { hi: string; en: string };
  answer: { hi: string; en: string };
  aliases: string[];
  mode: string;
  route: string;
  urgent: boolean;
};

export const PRE_BOOKING_ANSWERS_VERSION = "1.2";
export const PRE_BOOKING_ANSWERS: PreBookingAnswer[] = [
  {
    "id": "PB-A01",
    "category": "A",
    "question": {
      "hi": "प्री-बुकिंग का मतलब क्या है?",
      "en": "What does pre-booking mean?"
    },
    "answer": {
      "hi": "जी, इसका मतलब है कि आप अपने या किसी अपने के लिए ज़रूरी व्यवस्थाएँ पहले से चुनकर लिखित में रख सकते हैं। जब ज़रूरत पड़े, परिवार को पता होता है कि किससे बात करनी है और क्या तय हुआ था।",
      "en": "It means choosing and recording arrangements for yourself or a loved one in advance. When help is needed, your family knows whom to contact and what was agreed."
    },
    "aliases": [
      "pre booking kya hai",
      "advance plan",
      "pehle booking"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A02",
    "category": "A",
    "question": {
      "hi": "अभी ज़रूरत नहीं है। क्या पहले से जानकारी ले सकता हूँ?",
      "en": "I don’t need the service now. Can I just ask about it?"
    },
    "answer": {
      "hi": "बिल्कुल। आप अभी सिर्फ़ जानकारी ले सकते हैं, परिवार से बात कर सकते हैं और बाद में फैसला कर सकते हैं। जानकारी लेने के लिए बुकिंग या भुगतान ज़रूरी नहीं है।",
      "en": "Of course. You can ask questions, talk it over with your family and decide later. There is no need to book or pay just to get information."
    },
    "aliases": [
      "abhi zarurat nahin",
      "healthy hoon",
      "future planning"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A03",
    "category": "A",
    "question": {
      "hi": "क्या मैं अपने लिए प्री-बुकिंग कर सकता हूँ?",
      "en": "Can I pre-book for myself?"
    },
    "answer": {
      "hi": "जी हाँ। आप अपनी पसंद की सेवाएँ और परिवार में किसे सूचना देनी है, यह पहले से तय कर सकते हैं। आप चाहें तो पहले विकल्प समझ लें।",
      "en": "Yes. You can choose your services and decide which family contact should be informed. You’re welcome to look at the options first."
    },
    "aliases": [
      "apne liye booking",
      "my own plan",
      "self planning"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A04",
    "category": "A",
    "question": {
      "hi": "क्या मैं अपने माता-पिता के लिए बुकिंग कर सकता हूँ?",
      "en": "Can I book for my parents?"
    },
    "answer": {
      "hi": "जी हाँ, आप उनके लिए जानकारी ले सकते हैं और भुगतान भी कर सकते हैं। उनकी पसंद या चेकअप की जानकारी दर्ज करने से पहले कृपया उनकी सहमति लें। अगर कोई उनकी ओर से फैसला करता है, टीम उसका अधिकार देखेगी।",
      "en": "Yes. You can enquire and pay on their behalf. Please obtain their consent before recording their preferences or check-up information. If someone acts for them, the team will verify their authority."
    },
    "aliases": [
      "parents ke liye",
      "maa papa booking",
      "family member"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A05",
    "category": "A",
    "question": {
      "hi": "मैं विदेश में रहता हूँ। क्या भारत में अपने माता-पिता या किसी रिश्तेदार के लिए प्री-बुकिंग कर सकता हूँ?",
      "en": "I live abroad. Can I pre-book for my parents or a relative in India?"
    },
    "answer": {
      "hi": "जी हाँ। भारत में जहाँ हमारी सेवा उपलब्ध है, वहाँ आप विदेश से भी अपने माता-पिता या रिश्तेदार के लिए व्यवस्था कर सकते हैं। कृपया उनका शहर बताइए। टीम उनकी सहमति, स्थानीय संपर्क और दूर से बुकिंग व भुगतान का तरीका समझा देगी।",
      "en": "Yes, you can plan for a parent or relative from abroad in an area we serve in India. Please tell me their city. The team can explain their consent, the local contact and how to book and pay from overseas."
    },
    "aliases": [
      "parents India NRI",
      "overseas family",
      "abroad se book",
      "videsh se maa papa ki booking",
      "book in India for a relative"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A08",
    "category": "A",
    "question": {
      "hi": "मेरा कोई रिश्तेदार नहीं है। क्या मैं अपने अंतिम संस्कार की व्यवस्था खुद पहले से कर सकता हूँ?",
      "en": "I have no relatives. Can I make my own arrangements in advance?"
    },
    "answer": {
      "hi": "जी हाँ। आप अपनी परंपरा, पसंद की रस्में और जगह पहले से लिखवा सकते हैं। अगर आपके पास कोई भरोसेमंद संपर्क नहीं है, तो कृपया टीम को बताइए। बुकिंग से पहले हम आपके साथ तय करेंगे कि निधन की सूचना कैसे मिलेगी और आगे की व्यवस्था किसके निर्देश पर होगी।",
      "en": "Yes. You can record your traditions, the rites you prefer and the location. Please tell us if there is no one you can name as a trusted contact. Before booking, we’ll discuss how we would be notified and whose instructions the team could act on."
    },
    "aliases": [
      "mera koi rishtedaar nahi",
      "no relatives",
      "main akela hoon",
      "own final rites",
      "no local contact"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A09",
    "category": "A",
    "question": {
      "hi": "मैं नहीं चाहता कि मेरे बच्चे या रिश्तेदार मेरा अंतिम संस्कार करें। क्या कोई दूसरा व्यक्ति या पंडित यह कर सकता है?",
      "en": "I don’t want my children or relatives to perform my last rites. Can someone else or a priest do it?"
    },
    "answer": {
      "hi": "जी, आप लिखवा सकते हैं कि आप किसकी भागीदारी चाहते हैं और किसकी नहीं। अगर आप किसी दूसरे भरोसेमंद व्यक्ति या पंडित से रस्में करवाना चाहते हैं, तो कृपया अपनी पसंद बताइए। टीम पहले देखेगी कि आपकी परंपरा और उस समय ज़रूरी अनुमति के अनुसार क्या संभव है।",
      "en": "Yes. You can record whom you do and don’t wish to take part. If you prefer another trusted person or a priest to perform the rites, please tell us. The team will check what is possible under your tradition and the permissions needed at the time."
    },
    "aliases": [
      "bacche antim sanskar na karein",
      "family ko involve nahi karna",
      "someone else to perform rites",
      "priest to perform my rites",
      "do not want children to perform cremation"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A10",
    "category": "A",
    "question": {
      "hi": "मैं वृद्धाश्रम में रहता हूँ। क्या मैं अपने लिए प्री-बुकिंग कर सकता हूँ?",
      "en": "I live in an old-age home. Can I pre-book for myself?"
    },
    "answer": {
      "hi": "जी हाँ। कृपया वृद्धाश्रम का शहर और इलाका बताइए। आपकी सहमति और आश्रम की अनुमति से टीम वहाँ के ज़िम्मेदार संपर्क के साथ पहले से तय कर सकती है कि सूचना कौन देगा और ज़रूरत पड़ने पर व्यवस्था कैसे शुरू होगी। आपकी पसंद की रस्में भी लिखित में दर्ज होंगी।",
      "en": "Yes. Please tell me the city and locality of the home. With your consent and the home’s agreement, the team can plan with its designated contact who would notify us and how arrangements would begin. Your preferred rites can also be recorded in writing."
    },
    "aliases": [
      "vridhaashram",
      "old age home",
      "senior living",
      "care home",
      "vriddhashram ke resident"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A06",
    "category": "A",
    "question": {
      "hi": "क्या पूरा पैकेज लेना पड़ेगा?",
      "en": "Do I have to buy a full package?"
    },
    "answer": {
      "hi": "नहीं जी। आप चाहें तो सिर्फ़ पंडित, अस्थि विसर्जन, तेरहवीं, श्राद्ध या बरसी जैसी एक सेवा भी चुन सकते हैं। कृपया बताइए, आप कौन-सी व्यवस्था पहले से तय करना चाहते हैं?",
      "en": "No. You can enquire about one service, such as a priest, ash immersion, thirteenth-day rites, Shradh or the death anniversary. Which arrangement would you like to plan?"
    },
    "aliases": [
      "sirf ek rasam",
      "only barsi",
      "custom package",
      "only pandit"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-A07",
    "category": "A",
    "question": {
      "hi": "क्या पहली बरसी तक की रस्में पहले से तय हो सकती हैं?",
      "en": "Can we plan rites through the first death anniversary?"
    },
    "answer": {
      "hi": "जी हाँ। आप अस्थि संचयन और विसर्जन, पिंडदान, तर्पण, श्राद्ध, तेरहवीं और पहली बरसी में से अपनी ज़रूरत की रस्में चुन सकते हैं। कृपया परिवार की परंपरा और, अगर मालूम हो, तारीख बता दें।",
      "en": "Yes. You can choose the rites your family wants, including ash collection and immersion, Pind Daan, Tarpan, Shradh, the thirteenth day and the first death anniversary. Please share your tradition and any date you already know."
    },
    "aliases": [
      "first year ritual",
      "barsi date",
      "baad ki pooja"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B01",
    "category": "B",
    "question": {
      "hi": "प्री-बुकिंग पैकेज कितने के हैं?",
      "en": "How much are the pre-booking packages?"
    },
    "answer": {
      "hi": "जी, अभी की संदर्भ दरें हैं — सम्मान सेवा ₹29,999, श्रद्धा सेवा ₹69,999 और मोक्ष संकल्प सेवा ₹1,49,999। आपके शहर, चुनी सेवाओं और अलग शुल्क के आधार पर कुल रकम लिखित कोटेशन में दी जाएगी।",
      "en": "The reference prices are ₹29,999 for Samman Sewa, ₹69,999 for Shraddha Sewa and ₹1,49,999 for Moksha Sankalp Sewa. The written quote will show the total for your city, chosen services and any separate charges."
    },
    "aliases": [
      "package price",
      "price list",
      "kitna kharcha",
      "rate"
    ],
    "mode": "approved_reference",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B02",
    "category": "B",
    "question": {
      "hi": "सम्मान सेवा में क्या मिलता है?",
      "en": "What does Samman Sewa include?"
    },
    "answer": {
      "hi": "यह लकड़ी से अंतिम संस्कार वाले दिन की व्यवस्था है। इसमें स्थानीय शव वाहन, पंडित, सामग्री और स्थल से समन्वय जैसी सेवाएँ हैं। कृपया अंतिम कोटेशन में देख लें कि आपके शहर में क्या शामिल है।",
      "en": "It is for the day of a wood cremation. It includes arrangements such as local transport, a priest, materials and venue coordination. Please check the quote for what is included in your city."
    },
    "aliases": [
      "samman sewa",
      "basic package",
      "cremation day"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B03",
    "category": "B",
    "question": {
      "hi": "श्रद्धा सेवा में सम्मान सेवा से क्या ज़्यादा है?",
      "en": "What does Shraddha Sewa add to Samman Sewa?"
    },
    "answer": {
      "hi": "सम्मान सेवा के साथ अस्थि संचयन और विसर्जन की व्यवस्थाएँ जुड़ती हैं। परिवार का वाहन, घाट, यात्रा की दूरी और अतिरिक्त खर्च तय करने के लिए कृपया अपनी जगह बताइए।",
      "en": "It adds arrangements for collecting and immersing ashes. Please tell us your location so the quote can confirm the family vehicle, ghat, travel distance and extra costs."
    },
    "aliases": [
      "shraddha sewa",
      "asthi plan",
      "samman difference"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B04",
    "category": "B",
    "question": {
      "hi": "मोक्ष संकल्प सेवा किनके लिए है?",
      "en": "Who is Moksha Sankalp Sewa for?"
    },
    "answer": {
      "hi": "यह उन परिवारों के लिए है जो अंतिम संस्कार और अस्थि संबंधी व्यवस्थाओं के साथ तेरहवीं तक की चुनी हुई रस्मों में भी मदद चाहते हैं। कौन-सी रस्म और भोजन शामिल हैं, यह लिखित कोटेशन में तय होगा।",
      "en": "It is for families who want help with selected rites through the thirteenth day, alongside cremation and ash arrangements. The written quote will say which rites and meal arrangements are included."
    },
    "aliases": [
      "sankalp sewa",
      "thirteen days",
      "terahvi package"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B05",
    "category": "B",
    "question": {
      "hi": "फ्रीज़र, जगह का किराया और अतिरिक्त यात्रा शामिल हैं?",
      "en": "Are a freezer, venue hire and extra travel included?"
    },
    "answer": {
      "hi": "हर पैकेज में नहीं। कृपया कोटेशन में शामिल और अलग से देय खर्च देख लें। हम फ्रीज़र, लंबी यात्रा, स्थल शुल्क और जहाँ लागू हो, कर अलग से स्पष्ट कर सकते हैं।",
      "en": "Not in every package. Please check the quote for what is included and what costs extra. A freezer, longer travel, venue charges and applicable taxes can be shown separately."
    },
    "aliases": [
      "freezer included",
      "venue fee",
      "extra kharcha",
      "GST"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B06",
    "category": "B",
    "question": {
      "hi": "क्या आज की कीमत जीवन भर के लिए तय है?",
      "en": "Is today’s price locked for life?"
    },
    "answer": {
      "hi": "नहीं जी। आपके लिए वही कीमत, सेवाएँ और अवधि तय हैं जो स्वीकार किए गए लिखित कोटेशन और अनुबंध में हैं। नई सेवा, तारीख या नवीनीकरण पर अलग से लिखित जानकारी लें।",
      "en": "No. Your accepted written quote and agreement govern the price, services and term. Please ask for written details if you add services, change dates or renew."
    },
    "aliases": [
      "price lock",
      "life time price",
      "badhega kya"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-B07",
    "category": "B",
    "question": {
      "hi": "मुझे सही खर्च कैसे पता चलेगा?",
      "en": "How can I find out the total cost?"
    },
    "answer": {
      "hi": "कृपया शहर और अपनी ज़रूरत बताइए। टीम लिखित कोटेशन में बताएगी कि क्या शामिल है, क्या अलग से देना होगा और कब भुगतान करना है। उसे देखकर ही आप फैसला करें।",
      "en": "Please share the city and what you need. The team can give you a written quote showing what is included, what costs extra and when payment is due, so you can decide."
    },
    "aliases": [
      "quotation maangna",
      "written price",
      "estimate bhejo"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C01",
    "category": "C",
    "question": {
      "hi": "प्री-बुकिंग कैसे शुरू करूँ?",
      "en": "How do I get started?"
    },
    "answer": {
      "hi": "कृपया बताइए, योजना किसके लिए है, शहर कौन-सा है और आपको कौन-सी सेवाएँ चाहिए। टीम पहले विकल्प और लिखित कोटेशन समझाएगी। उसके बाद ही आप तय करें कि आगे बढ़ना है या नहीं।",
      "en": "Please tell me who the plan is for, the city and the services you want. The team will explain the options and written quote first. You can then decide whether to go ahead."
    },
    "aliases": [
      "process kya",
      "start booking",
      "prebook kaise"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C02",
    "category": "C",
    "question": {
      "hi": "मैंने फ़ॉर्म भर दिया। क्या बुकिंग पक्की है?",
      "en": "I submitted the form. Is my booking confirmed?"
    },
    "answer": {
      "hi": "अभी नहीं। फ़ॉर्म से आपका अनुरोध जाता है। आपकी लिखित स्वीकृति और लागू भुगतान की जाँच के बाद कंपनी बुकिंग की लिखित पुष्टि और संदर्भ नंबर देगी।",
      "en": "Not yet. The form sends an enquiry. After you accept the written terms and the required payment is verified, the company issues a written confirmation and booking reference."
    },
    "aliases": [
      "form filled",
      "form submit",
      "booking confirm hui kya"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C03",
    "category": "C",
    "question": {
      "hi": "पहली बार पूछताछ में कौन-से कागज़ चाहिए?",
      "en": "Do I need documents just to enquire?"
    },
    "answer": {
      "hi": "शुरू में सेवा की ज़रूरत, शहर और किसके लिए योजना है, इतना बताना काफ़ी है। आगे पहचान, आयु या अनुमति की जाँच ज़रूरी हो तो टीम सुरक्षित तरीका बताएगी। कृपया यहाँ पहचानपत्र की फोटो न भेजें।",
      "en": "To start, tell us the service you need, the city and who the plan is for. If identity, age or permission needs checking later, the team will explain a secure way to do it. Please don’t upload ID here."
    },
    "aliases": [
      "pehle kya documents",
      "identity proof",
      "age proof"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C04",
    "category": "C",
    "question": {
      "hi": "क्या परिवार का संपर्क ही मेरा रिफंड लेने वाला व्यक्ति होगा?",
      "en": "Is my family contact automatically my refund nominee?"
    },
    "answer": {
      "hi": "ज़रूरी नहीं। परिवार संपर्क वह है जिसे जरूरत पर सूचना दी जाए। विशेष रिफंड लेने के लिए आप किसी व्यक्ति का नाम अलग से लिखित में दर्ज करा सकते हैं। टीम दोनों भूमिकाएँ समझा देगी।",
      "en": "Not necessarily. A family contact is someone we may notify. You can name a separate person in writing to receive a special refund. The team can help record the two roles."
    },
    "aliases": [
      "nominee",
      "family contact",
      "refund nominee"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C05",
    "category": "C",
    "question": {
      "hi": "मेरे परिवार को बुकिंग का पता कैसे चलेगा?",
      "en": "How will my family know about my booking?"
    },
    "answer": {
      "hi": "आपकी अनुमति से टीम परिवार का मुख्य और एक वैकल्पिक संपर्क दर्ज कर सकती है। अगर आप सहज हों, कृपया बुकिंग संदर्भ और आधिकारिक नंबर उनके साथ भी साझा कर दें।",
      "en": "With your permission, the team can record a primary and backup family contact. If you’re comfortable, please share your booking reference and the official number with them too."
    },
    "aliases": [
      "family ko bataana",
      "family knows",
      "keep papers"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C06",
    "category": "C",
    "question": {
      "hi": "क्या बाद में शहर, सेवा या नाम बदल सकता हूँ?",
      "en": "Can I change the city, service or beneficiary later?"
    },
    "answer": {
      "hi": "जी, आप बदलाव का अनुरोध कर सकते हैं। वह अपने आप नहीं होगा। कृपया बुकिंग संदर्भ और जो बदलाव चाहते हैं, वह बताइए। टीम उपलब्धता, नई कीमत और आपकी लिखित शर्तें देखकर बताएगी।",
      "en": "You can request a change. Please share your booking reference and what you want changed. The team will check availability, any price difference and your written terms before confirming."
    },
    "aliases": [
      "city change",
      "transfer booking",
      "person change",
      "modify plan"
    ],
    "mode": "contract_context",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-C07",
    "category": "C",
    "question": {
      "hi": "मेरी पुरानी बुकिंग पर नए नियम लगेंगे?",
      "en": "Do new rules apply to my old booking?"
    },
    "answer": {
      "hi": "अपने आप नहीं। आपकी पहले से पक्की बुकिंग में जो शर्तें लिखित में स्वीकार हुई थीं, टीम पहले उन्हें देखेगी। कृपया बुकिंग संदर्भ बताइए।",
      "en": "Not automatically. The team will first review the written terms you accepted for your confirmed booking. Please share your booking reference."
    },
    "aliases": [
      "old booking",
      "older plan",
      "old terms",
      "different brochure"
    ],
    "mode": "contract_context",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-D01",
    "category": "D",
    "question": {
      "hi": "क्या किस्तों में पैसा दे सकते हैं?",
      "en": "Can I pay in instalments?"
    },
    "answer": {
      "hi": "जी, पात्र घरेलू प्री-बुकिंग में 6 से 12 ब्याज-मुक्त किस्तों का विकल्प है। कृपया अपनी पसंद बताइए। लिखित मंज़ूरी के बाद टीम किस्त की रकम और देय तारीखें बताएगी।",
      "en": "Yes. Eligible domestic pre-bookings offer 6 to 12 interest-free instalments. Please tell us what suits you. After written approval, the team will provide the amounts and due dates."
    },
    "aliases": [
      "kist",
      "EMI",
      "installment",
      "interest free"
    ],
    "mode": "public",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D02",
    "category": "D",
    "question": {
      "hi": "मेरी उम्र 70 से ज़्यादा है। क्या मैं किस्त के लिए आवेदन कर सकता हूँ?",
      "en": "I’m over 70. Can I apply for instalments?"
    },
    "answer": {
      "hi": "जी हाँ। नई घरेलू योजना में जिसके लिए बुकिंग हो रही है, उसकी उम्र आवेदन की तारीख पर कम-से-कम 18 वर्ष होनी चाहिए। कोई ऊपरी उम्र सीमा नहीं है। हेल्थ चेकअप और लिखित मंज़ूरी सभी किस्त आवेदकों के लिए लागू हैं।",
      "en": "Yes. Under the revised domestic plan, the person the booking is for must be at least 18 on the application date. There is no upper age limit. The health check and written approval are still required."
    },
    "aliases": [
      "age limit",
      "70 above",
      "75 years",
      "senior EMI"
    ],
    "mode": "revised_policy",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D03",
    "category": "D",
    "question": {
      "hi": "किस्त के लिए हेल्थ चेकअप कराना ज़रूरी है?",
      "en": "Do I need a health check to pay in instalments?"
    },
    "answer": {
      "hi": "जी हाँ। किस्त योजना में पंजीकृत डॉक्टर से हेल्थ चेकअप ज़रूरी है। टीम पहले बता देगी कि चेकअप कैसे होगा। आपकी सहमति से डॉक्टर अधिकृत टीम को सिर्फ़ पात्रता की स्थिति बताएँगे।",
      "en": "Yes. A registered medical practitioner must carry out the check. The team will explain how it works. With your consent, the doctor shares only the eligibility status with the authorised team."
    },
    "aliases": [
      "health check",
      "doctor checkup",
      "medical mandatory"
    ],
    "mode": "revised_policy",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D04",
    "category": "D",
    "question": {
      "hi": "क्या मेडिकल रिपोर्ट या टेस्ट रिज़ल्ट भेजना होगा?",
      "en": "Do I need to send a medical report or test results?"
    },
    "answer": {
      "hi": "नहीं जी। आपको मेडिकल रिपोर्ट, टेस्ट रिज़ल्ट या फिटनेस सर्टिफिकेट जमा नहीं करना है। कृपया इनमें से कोई भी दस्तावेज़ चैट में न भेजें।",
      "en": "No. You do not need to submit a medical report, test results or a fitness certificate. Please don’t send any of these documents in chat."
    },
    "aliases": [
      "medical report",
      "fitness certificate",
      "test results",
      "upload report"
    ],
    "mode": "revised_policy",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D05",
    "category": "D",
    "question": {
      "hi": "अगर पूरा भुगतान करूँ तो भी चेकअप कराना होगा?",
      "en": "Do I need the health check if I pay in full?"
    },
    "answer": {
      "hi": "नहीं जी। पूरा भुगतान एक साथ करने पर किस्त योजना वाला हेल्थ चेकअप ज़रूरी नहीं है। अलग से बीमा चुनते हैं तो उसकी शर्तें बीमाकर्ता बताएगा।",
      "en": "No. The instalment health check is not required when you pay in full. If you choose separate insurance, its provider will explain its own requirements."
    },
    "aliases": [
      "full payment check",
      "lump sum",
      "ek saath payment"
    ],
    "mode": "revised_policy",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D06",
    "category": "D",
    "question": {
      "hi": "मंज़ूरी आने से पहले पहली किस्त भेज दूँ?",
      "en": "Should I send the first instalment before approval?"
    },
    "answer": {
      "hi": "अभी नहीं जी। कृपया पहली किस्त या किस्त योजना का अग्रिम तभी भेजें जब लिखित मंज़ूरी मिल जाए और भुगतान के समय वह वैध हो।",
      "en": "Not yet. Please wait until you have written approval and it is still valid at the time you pay."
    },
    "aliases": [
      "pending approval",
      "first EMI",
      "advance dena"
    ],
    "mode": "revised_policy",
    "route": "eligibility",
    "urgent": false
  },
  {
    "id": "PB-D07",
    "category": "D",
    "question": {
      "hi": "किस्त मंज़ूर नहीं हुई तो क्या कर सकता हूँ?",
      "en": "What if my instalment plan is not approved?"
    },
    "answer": {
      "hi": "अगर किस्त मंज़ूर नहीं हुई, तो आप चाहें तो एकमुश्त भुगतान का विकल्प देख सकते हैं। यदि निर्णय की समीक्षा चाहते हैं, कृपया टीम से बात करें। मंज़ूरी के बिना किस्त न भेजें।",
      "en": "You can ask about paying in full. If you would like the decision reviewed, please speak to the team. Do not send an instalment without approval."
    },
    "aliases": [
      "EMI rejected",
      "not eligible",
      "declined instalment"
    ],
    "mode": "revised_policy",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-E01",
    "category": "E",
    "question": {
      "hi": "पैसा कहाँ भेजना है?",
      "en": "Where should I pay?"
    },
    "answer": {
      "hi": "कृपया सिर्फ़ लिखित कोटेशन में बताए गए सत्यापित कंपनी माध्यम से भुगतान करें। किसी निजी खाते या व्यक्तिगत भुगतान लिंक पर पैसा न भेजें।",
      "en": "Please pay only through the verified company channel shown in your written quote. Do not send money to a personal account or personal payment link."
    },
    "aliases": [
      "pay kaise",
      "bank account",
      "official payment",
      "UPI"
    ],
    "mode": "public",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-E02",
    "category": "E",
    "question": {
      "hi": "मेरे पास पेमेंट का स्क्रीनशॉट है। क्या बुकिंग पक्की है?",
      "en": "I have a payment screenshot. Is my booking confirmed?"
    },
    "answer": {
      "hi": "अभी नहीं जी। वित्त टीम पहले भुगतान जाँचेगी। बुकिंग तब पक्की मानें जब आपको लिखित पुष्टि और बुकिंग संदर्भ मिल जाए।",
      "en": "Not yet. The Finance team first verifies the payment. Treat the booking as confirmed only when you receive written confirmation and a booking reference."
    },
    "aliases": [
      "payment screenshot",
      "receipt",
      "paise bheje",
      "booking pakki"
    ],
    "mode": "public",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-E03",
    "category": "E",
    "question": {
      "hi": "मैंने मंज़ूरी आने से पहले पैसे भेज दिए। अब क्या होगा?",
      "en": "I paid before I was approved. What happens now?"
    },
    "answer": {
      "hi": "इससे बुकिंग पक्की नहीं होती। कृपया आवेदन या बुकिंग संदर्भ बताइए। संशोधित नियम लागू होने पर वित्त टीम रकम जाँचकर मूल भुगतान माध्यम से बिना कटौती लौटाएगी। बैंक की जानकारी यहाँ न भेजें।",
      "en": "That does not confirm your booking. Please share your application or booking reference. Where the revised terms apply, Finance will verify and return the payment without deduction through the original channel. Please don’t share bank details here."
    },
    "aliases": [
      "paid before approval",
      "expired approval",
      "refund advance"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-E04",
    "category": "E",
    "question": {
      "hi": "एक किस्त छूट गई। क्या मेरी बुकिंग रद्द हो गई?",
      "en": "I missed an instalment. Has my booking been cancelled?"
    },
    "answer": {
      "hi": "ज़रूरी नहीं। लागू शर्तों में लिखित सूचना के बाद किस्त भरने के लिए 30 दिन मिल सकते हैं। कृपया बुकिंग संदर्भ दें, ताकि टीम आपकी शर्तें और बकाया रकम देख सके।",
      "en": "Not necessarily. Where your terms provide for it, you may have 30 days after written notice to catch up. Please share the booking reference so the team can check your terms and balance."
    },
    "aliases": [
      "missed installment",
      "late EMI",
      "grace period",
      "kist chhoot gayi"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-E05",
    "category": "E",
    "question": {
      "hi": "प्री-बुकिंग कितने समय के लिए होती है?",
      "en": "How long does pre-booking last?"
    },
    "answer": {
      "hi": "संशोधित घरेलू योजना में अवधि 12 महीने है। कृपया अपनी लिखित बुकिंग पुष्टि में शुरू और खत्म होने की तारीख देख लें। सिर्फ़ आवेदन या कोटेशन मिलने से अवधि शुरू नहीं होती।",
      "en": "The revised domestic plan has a 12-month term. Please check the start and end dates on your written booking confirmation. An application or quote does not start the term."
    },
    "aliases": [
      "12 months",
      "validity",
      "start date",
      "plan kitne saal"
    ],
    "mode": "contract_context",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-E06",
    "category": "E",
    "question": {
      "hi": "नवीनीकरण ज़रूरी है? कितना खर्च आएगा?",
      "en": "Do I have to renew? What does renewal cost?"
    },
    "answer": {
      "hi": "नहीं जी, नवीनीकरण आपकी पसंद है। लागू योजना में शुल्क पहले से तय कंपनी की सेवा रकम का 5% है, कर अलग हो सकता है। दूसरी एजेंसी के खर्च और बीमा प्रीमियम इस हिसाब में नहीं जुड़ते। आपकी नई सहमति के बिना नवीनीकरण नहीं होगा।",
      "en": "No. Renewal is your choice. Where the plan applies, the charge is 5% of the original agreed company service amount, before any applicable tax. Outside providers and insurance are not part of that calculation. We don’t renew without your fresh acceptance."
    },
    "aliases": [
      "renewal",
      "5 percent",
      "auto debit",
      "renew charges"
    ],
    "mode": "contract_context",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-E07",
    "category": "E",
    "question": {
      "hi": "अवधि खत्म हो गई और सेवा नहीं ली। मेरे पैसे का क्या होगा?",
      "en": "The term ended and I didn’t use the service. What happens to my money?"
    },
    "answer": {
      "hi": "सिर्फ़ अवधि खत्म होने से 10% कटौती अपने आप नहीं लगती। टीम सेवा या पहले से मंज़ूर खर्च, अगर कोई हों, जाँचकर बची राशि का लिखित हिसाब देगी। बिना आपकी सहमति पैसा अगले साल में नहीं जाएगा।",
      "en": "Expiry alone does not automatically trigger a 10% charge. The team will check any services or previously agreed costs and give you a written calculation of the unused balance. The money will not roll into a new term without your consent."
    },
    "aliases": [
      "term ended",
      "expiry refund",
      "unused balance",
      "not renewing"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-F01",
    "category": "F",
    "question": {
      "hi": "बुकिंग है और परिवार में अभी निधन हुआ है। क्या करें?",
      "en": "We have a booking and there has just been a death. What should we do?"
    },
    "answer": {
      "hi": "आपके परिवार के प्रति मेरी संवेदनाएँ। कृपया अभी +91 92201 47229 पर कॉल करें। बुकिंग संदर्भ पास हो तो बताइए, लेकिन उसे ढूँढ़ने के लिए कॉल में देर न करें।",
      "en": "I’m sorry for your loss. Please call +91 92201 47229 now. If the booking reference is handy, have it ready, but do not delay calling to look for it."
    },
    "aliases": [
      "booked death",
      "activation",
      "death ho gayi",
      "call now"
    ],
    "mode": "public",
    "route": "duty",
    "urgent": true
  },
  {
    "id": "PB-F02",
    "category": "F",
    "question": {
      "hi": "बुकिंग एक शहर की है, निधन दूसरे शहर में हुआ। क्या होगा?",
      "en": "The booking was in one city, but the death occurred elsewhere. What happens?"
    },
    "answer": {
      "hi": "कृपया वर्तमान शहर और इलाका बताइए। पहले से बुक शहर में ले जाना अपने आप तय नहीं है। टीम स्थानीय संस्कार, पार्थिव शरीर ले जाने या अस्थियाँ बाद में लाने के विकल्प जाँचेगी। तत्काल मदद के लिए +91 92201 47229 पर कॉल करें।",
      "en": "Please tell us the current city and locality. Transfer to the booked city is not automatic. The team can check local cremation, transfer of remains or transfer of ashes later. For urgent help, call +91 92201 47229."
    },
    "aliases": [
      "book Delhi death Jaipur",
      "death another city",
      "transport"
    ],
    "mode": "contract_context",
    "route": "duty",
    "urgent": true
  },
  {
    "id": "PB-F03",
    "category": "F",
    "question": {
      "hi": "सारी किस्तें पूरी होने से पहले निधन हो जाए तो बाकी किस्तें देनी होंगी?",
      "en": "What if a person dies before all instalments are paid?"
    },
    "answer": {
      "hi": "पुष्ट बुकिंग पर लागू शर्तों के अनुसार नामित व्यक्ति के निधन पर बची सेवा-किस्तें माफ़ हो सकती हैं। कृपया टीम को तुरंत सूचना और बुकिंग संदर्भ दें। टीम बताएगी कि कौन-सी सेवा और किस्त इस नियम में आती है।",
      "en": "Under the applicable confirmed booking terms, outstanding service instalments may be waived on the beneficiary’s death. Please notify us promptly and share the booking reference. The team will confirm which services and instalments the term covers."
    },
    "aliases": [
      "before EMI complete",
      "balance waive",
      "death kist"
    ],
    "mode": "contract_context",
    "route": "duty",
    "urgent": false
  },
  {
    "id": "PB-F04",
    "category": "F",
    "question": {
      "hi": "बुकिंग इस्तेमाल करने के लिए निधन के बाद कौन-से कागज़ लगेंगे?",
      "en": "What paperwork is needed to use a booking after death?"
    },
    "answer": {
      "hi": "बुकिंग संदर्भ से शुरू करें। टीम बताएगी कि निधन का कौन-सा प्रमाण, परिवार की अनुमति या अस्पताल की रिलीज़ चाहिए। कृपया पहचानपत्र या मृत्यु प्रमाणपत्र खुले चैट में न भेजें।",
      "en": "Start with the booking reference. The team will explain what evidence of death, family authority or hospital release is needed. Please don’t send identity documents or death certificates in open chat."
    },
    "aliases": [
      "documents after death",
      "death proof",
      "release kaghaz"
    ],
    "mode": "public",
    "route": "documentation",
    "urgent": false
  },
  {
    "id": "PB-F05",
    "category": "F",
    "question": {
      "hi": "निधन बुकिंग की अवधि में हुआ, पर सूचना बाद में पहुँची। अब क्या होगा?",
      "en": "The death occurred during the term, but we notified you later. What happens?"
    },
    "answer": {
      "hi": "टीम केवल देर से सूचना आने के कारण मना नहीं करेगी। कृपया बुकिंग संदर्भ और निधन की तारीख बताएँ। आपकी लिखित शर्तें और ज़रूरी प्रमाण देखकर आगे की जानकारी दी जाएगी।",
      "en": "Late notice alone should not decide the outcome. Please share the booking reference and date of death. The team will check your accepted terms and evidence and explain the next step."
    },
    "aliases": [
      "death in term reported late",
      "expired when informed",
      "late call"
    ],
    "mode": "contract_context",
    "route": "duty",
    "urgent": false
  },
  {
    "id": "PB-F06",
    "category": "F",
    "question": {
      "hi": "पहली बरसी बुकिंग की अवधि के बाद पड़े तो क्या दोबारा शुल्क देना होगा?",
      "en": "Do we have to renew just because the first anniversary falls after the term?"
    },
    "answer": {
      "hi": "अगर बरसी पहले से लिखित सेवा सूची में शामिल है और बुकिंग की सेवा वैध रूप से चालू की गई थी, तो सिर्फ़ इस वजह से नवीनीकरण ज़रूरी नहीं। कृपया अपनी सेवा सूची टीम को दिखाएँ।",
      "en": "If the rite is in the accepted service schedule and the booking was validly activated, renewal is not required merely because the anniversary falls later. Please ask the team to review your schedule."
    },
    "aliases": [
      "post-term barsi",
      "rite after expiry",
      "renew only for barsi"
    ],
    "mode": "contract_context",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-F07",
    "category": "F",
    "question": {
      "hi": "क्या प्री-बुकिंग लेने से बीमा भी हो जाता है?",
      "en": "Does pre-booking automatically include insurance?"
    },
    "answer": {
      "hi": "नहीं जी। प्री-बुकिंग सेवा का अनुबंध है, बीमा पॉलिसी नहीं। अलग बीमा चुना है तो कवर और दावे की शर्तें बीमाकर्ता की जारी पॉलिसी से ही पता चलेंगी।",
      "en": "No. Pre-booking is a service agreement, not a policy. If you choose separate insurance, check coverage and claims against the policy issued by the insurer."
    },
    "aliases": [
      "insurance included",
      "life cover",
      "prebooking insurance"
    ],
    "mode": "public",
    "route": "prebooking",
    "urgent": false
  },
  {
    "id": "PB-G01",
    "category": "G",
    "question": {
      "hi": "पुष्टि के 30 दिनों के भीतर प्री-बुकिंग रद्द करूँ तो?",
      "en": "What if I cancel within 30 days of confirmation?"
    },
    "answer": {
      "hi": "निधन और सेवा शुरू होने से पहले, यदि कोई सेवा नहीं ली गई है, तो सामान्य नियम में पैसा लौटाया जाता है। पहले से लिखित रूप में स्वीकार किया गया कोई गैर-वापसी योग्य खर्च लागू हो तो टीम उसका हिसाब बताएगी। कृपया बुकिंग संदर्भ दें।",
      "en": "Before death or service activation, and if nothing has been provided, the ordinary rule is to refund the payment, less any separately disclosed non-refundable cost you agreed to in writing. Please share your booking reference so the team can check it."
    },
    "aliases": [
      "cancel within 30 days",
      "advance cancelled before death",
      "What if I cancel within 30 days of confirmation"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G02",
    "category": "G",
    "question": {
      "hi": "30 दिन के बाद रद्द करूँ या कुछ सेवा ले चुका हूँ तो?",
      "en": "What if I cancel after 30 days or have used some services?"
    },
    "answer": {
      "hi": "कोई सेवा इस्तेमाल नहीं हुई है, तो सामान्यतः वास्तविक भुगतान पर 10% कटता है, पूरे पैकेज पर नहीं। कुछ सेवा ली है, तो पहले उसकी तय कीमत घटती है, फिर बचे भुगतान पर लागू 10% का हिसाब होता है। कृपया संदर्भ बताइए ताकि टीम लिखित हिसाब दे सके।",
      "en": "Where no service has been used after 30 days, the ordinary deduction is 10% of what you paid, not the package price. If you used some services, their agreed value is deducted first, then the applicable 10% is calculated on the remaining payment. Please share your reference for a written breakdown."
    },
    "aliases": [
      "after 30 days cancel",
      "partial service",
      "used items"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G03",
    "category": "G",
    "question": {
      "hi": "निधन के बाद तय सेवा रद्द करनी पड़े तो?",
      "en": "What if we cancel a scheduled service after a death?"
    },
    "answer": {
      "hi": "सामान्य समय वाली सेवा में 48 घंटे या उससे पहले 25%, 24 से 48 घंटे से कम पहले 50%, और 24 घंटे से कम में 100% कटौती लागू हो सकती है। यह केवल रद्द की गई सेवा के लिए दी रकम पर है। आपका मामला कौन-से नियम में आता है, टीम जाँचेगी।",
      "en": "For ordinary customer cancellation, the applicable deductions may be 25% at 48 hours or more, 50% at 24 to under 48 hours, and 100% under 24 hours. These apply to payments for the cancelled item. The team will check which rule applies to your case."
    },
    "aliases": [
      "cancel scheduled after death",
      "24 hours",
      "48 hours"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G04",
    "category": "G",
    "question": {
      "hi": "अंतिम संस्कार कहीं और हो गया और भारत ऑर्गेनिक एक्सपो को पहली बार बाद में बताया। क्या रिफंड मिल सकता है?",
      "en": "Cremation took place elsewhere and we first told you afterwards. Can we get a refund?"
    },
    "answer": {
      "hi": "आपके परिवार के प्रति मेरी संवेदनाएँ। पुष्ट बुकिंग में यह खास नियम लिखित में स्वीकार हो, पहली सूचना कहीं और संस्कार हो जाने के बाद मिली हो और भारत ऑर्गेनिक एक्सपो ने सेवा न दी हो, तो रिफंड संभव है। अप्रयुक्त अंतिम संस्कार सेवा के लिए मिली पात्र रकम पर एक बार 10% कटता है। कृपया बुकिंग संदर्भ दें ताकि टीम सत्यापन कर सके।",
      "en": "I’m sorry for your loss. A refund may apply if the booking was confirmed, this term was accepted in writing, we were first told after cremation elsewhere and Bharat Organic Expo did not provide the service. The one-time 10% applies only to eligible money received for the unused cremation service. Please share your booking reference for review."
    },
    "aliases": [
      "cremation elsewhere first notice",
      "late notice refund",
      "already funeral"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G05",
    "category": "G",
    "question": {
      "hi": "इस खास रिफंड की रकम किसे मिलेगी?",
      "en": "Who receives this special refund?"
    },
    "answer": {
      "hi": "पहचान और लिखित नामांकन की जाँच के बाद रकम रिफंड के लिए नामित व्यक्ति को दी जाती है। भुगतानकर्ता अलग है तो उसकी लिखित सहमति भी देखी जाएगी। नाम दर्ज नहीं है या विवाद है तो कृपया टीम से समीक्षा माँगें। बैंक विवरण चैट में न लिखें।",
      "en": "It goes to the written refund nominee once identity and nomination are verified. If someone else paid, their written authority is checked where applicable. Please ask the team to review a missing or disputed nomination, and don’t share bank details in chat."
    },
    "aliases": [
      "who gets refund",
      "nominee not found",
      "refund bank",
      "separate payer"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G06",
    "category": "G",
    "question": {
      "hi": "क्या 10% पूरे पैकेज पर कटेगा?",
      "en": "Does the 10% apply to the whole package?"
    },
    "answer": {
      "hi": "नहीं जी, इस खास मामले में केवल अप्रयुक्त अंतिम संस्कार सेवा के लिए मिली पात्र रकम पर। उदाहरण के लिए, उस मद के लिए ₹20,000 मिले हों तो ₹2,000 कटकर ₹18,000 बनते हैं। अगर ₹5,000 पहले लौटे हैं तो ₹13,000 बाकी होंगे। असली हिसाब टीम जाँचेगी।",
      "en": "No. In this special case it applies only to eligible money received for the unused cremation service. On ₹20,000 that means a ₹2,000 deduction, leaving ₹18,000. If ₹5,000 was already returned, ₹13,000 remains. The team will verify the actual amount."
    },
    "aliases": [
      "10 percent whole package",
      "refund example",
      "20000",
      "13000"
    ],
    "mode": "contract_context",
    "route": "finance",
    "urgent": false
  },
  {
    "id": "PB-G07",
    "category": "G",
    "question": {
      "hi": "मंज़ूर रिफंड कब तक भेजा जाएगा?",
      "en": "When will an approved refund be sent?"
    },
    "answer": {
      "hi": "मंज़ूरी के बाद रिफंड आम तौर पर 7 से 10 कार्यदिवस में भेजा जाता है, या जहाँ कम अवधि लागू हो, उसके भीतर। बैंक में दिखने में अलग समय लग सकता है। स्थिति पूछने के लिए कृपया बुकिंग या रिफंड संदर्भ दें।",
      "en": "Approved refunds usually take 7 to 10 working days to process, or a shorter period where required. Your bank may take additional time to show it. Please share your booking or refund reference to check the status."
    },
    "aliases": [
      "refund kitne din",
      "status",
      "refund kab",
      "7 to 10"
    ],
    "mode": "public",
    "route": "finance",
    "urgent": false
  }
];
