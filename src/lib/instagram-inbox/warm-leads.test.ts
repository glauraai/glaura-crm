import { describe, expect, it } from "vitest";
import {
  categorizeIgConversation,
  extractContactFromMessages,
  isAutoReplyOnly,
} from "./warm-leads";

describe("extractContactFromMessages", () => {
  it("extracts French phone numbers and emails from DM text", () => {
    const res = extractContactFromMessages([
      "Bonjour, mon numéro est 06 63 97 09 50",
      "Mon mail : Contact@Salon-Paris.fr",
    ]);
    expect(res.phone).toBe("06 63 97 09 50");
    expect(res.email).toBe("contact@salon-paris.fr");
  });

  it("returns nulls when no contact info is present", () => {
    expect(extractContactFromMessages(["Bonjour, merci !"])).toEqual({
      phone: null,
      email: null,
    });
  });
});

describe("isAutoReplyOnly", () => {
  it("detects salon auto-responders", () => {
    expect(
      isAutoReplyOnly([
        "RÉPONSE AUTOMATIQUE: Bonjour, pour toutes demandes de RDV/devis, veuillez consulter notre page Planity.",
      ]),
    ).toBe(true);
    expect(
      isAutoReplyOnly([
        "Bonjour, pour toute prise de RDV et Tarif veuillez consulter notre page Planity",
      ]),
    ).toBe(true);
    expect(
      isAutoReplyOnly([
        "Bonjour, pour toute prise de RDV veuillez consulter Planity",
        "Oui je suis dispo demain à 14h pour une démo !",
      ]),
    ).toBe(false);
  });
});

describe("categorizeIgConversation", () => {
  it("classifies auto-responders as AUTO_REPLY instead of CHAUD", () => {
    const res = categorizeIgConversation({
      username: "chezedgarparis",
      inboundTexts: [
        "RÉPONSE AUTOMATIQUE: Bonjour, pour toutes demandes de RDV/devis, nous ne répondons pas ici.",
      ],
      existingQualification: null,
      matchedSalonStatus: null,
      hasProSignal: true,
    });
    expect(res.category).toBe("AUTO_REPLY");
  });

  it("classifies phone drop or demo request as CHAUD_INTERET_FORT", () => {
    const res = categorizeIgConversation({
      username: "pur_paris",
      inboundTexts: ["Oui, parfait. À demain 12h", "0652987258"],
      existingQualification: null,
      matchedSalonStatus: null,
      hasProSignal: true,
    });
    expect(res.category).toBe("CHAUD_INTERET_FORT");
    expect(res.suggestedQualification).toBe("CHAUD");
    expect(res.extractedPhone).toBe("06 52 98 72 58");
  });

  it("classifies pricing/info questions as TIEDE_INFO_PRIX", () => {
    const res = categorizeIgConversation({
      username: "la_bonnemaison",
      inboundTexts: ["d'accord, ce service est payant ? combien par mois ?"],
      existingQualification: null,
      matchedSalonStatus: null,
      hasProSignal: true,
    });
    expect(res.category).toBe("TIEDE_INFO_PRIX");
    expect(res.suggestedQualification).toBe("TIEDE");
  });

  it("marks signed salons as DEJA_CLIENT and no-reply as OUTBOUND_NO_REPLY", () => {
    expect(
      categorizeIgConversation({
        username: "client1",
        inboundTexts: ["Merci !"],
        existingQualification: null,
        matchedSalonStatus: "SIGNE",
        hasProSignal: true,
      }).category,
    ).toBe("DEJA_CLIENT");

    expect(
      categorizeIgConversation({
        username: "noreply1",
        inboundTexts: [],
        existingQualification: null,
        matchedSalonStatus: null,
        hasProSignal: true,
      }).category,
    ).toBe("OUTBOUND_NO_REPLY");
  });
});
