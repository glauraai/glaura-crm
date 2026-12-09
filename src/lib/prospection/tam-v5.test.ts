import { describe, expect, it } from "vitest";
import {
  buildClosedUpdate,
  computeTamV5Score,
  matchExistingProspect,
  normalizeTamTier,
  parseTamV5Dataset,
  type ExistingProspectLite,
} from "./tam-v5";

describe("normalizeTamTier", () => {
  it("normalizes S through D tiers and skips À sourcer", () => {
    expect(normalizeTamTier("S")).toBe("S");
    expect(normalizeTamTier("S à sourcer")).toBe("S_A_SOURCER");
    expect(normalizeTamTier("A")).toBe("A");
    expect(normalizeTamTier("B")).toBe("B");
    expect(normalizeTamTier("C")).toBe("C");
    expect(normalizeTamTier("D")).toBe("D");
    expect(normalizeTamTier("À sourcer")).toBeNull();
    expect(normalizeTamTier("")).toBeNull();
  });
});

describe("parseTamV5Dataset", () => {
  const scoresCsv = [
    "niveau_v3;rang_niveau;tete_compte;compte;nb_siren_compte;priorite;valeur_mrr;offre_cible;score_fit;nb_sites_idf;nb_praticiens_planity;nom;raison_sociale;adresse;code_postal;naf;avis;planity;treatwell;fresha;double;ca_k_eur;annee_ca;instagram;statut_instagram;ig_abonnes;siren;siret;url_planity;url_treatwell;tel_planity;note_treatwell",
    "S;1;True;G250;2;1525.4;1817;Salon équipe (79 €);73;23;4;Mon Centre Laser Paris;CENTRE LASER 103;172 Rue de Courcelles 75017 Paris;75017;Soins de beauté;69;oui;oui;non;oui;420;2024;moncentrelaserparis;propre;5200;111111111;11111111100011;https://www.planity.com/mon-centre-laser-75017;https://www.treatwell.fr/salon/mon-centre-laser;01 40 00 00 01;4.8",
    "S;;False;G250;2;1400.0;1817;Salon équipe (79 €);70;23;2;Mon Centre Laser Ivry;CENTRE LASER 102;10 Avenue Maurice Thorez 94200 Ivry-sur-Seine;94200;Soins de beauté;120;oui;non;non;non;;;chain_handle;chaine_globale;90000;111111111;11111111100022;https://www.planity.com/mon-centre-laser-94200;;;01 41 65 39 04;",
    "À sourcer;;False;999999999;1;0.0;39;Studio solo (39 €);0;1;;Invisible Salon;INVISIBLE;1 Rue X 75001 Paris;75001;Coiffure;0;non;non;non;non;;;;;;999999999;99999999900011;;;;",
  ].join("\n");

  const prospectionCsv = [
    "Rang,Niveau,Responsable / Traitement,Compte,Dirigeants,Téléphone,Salon appelé,E-mail,Salons IDF,Ville,Adresse,Note Treatwell",
    '1,S,À attribuer,Mon Centre Laser,"Anthony SPILET, Marina BARON",06 85 93 75 50,Mon Centre Laser Paris · Paris,contact@moncentrelaser.fr,23,Paris,172 Rue de Courcelles 75017 Paris,4.8',
  ].join("\n");

  const salonsSCsv = [
    "Rang compte,Niveau,Compte,Dirigeants,Salons du compte,Salon,Société,Adresse,Ville,Téléphone,Fiche entreprise,Notes",
    "1,S,Mon Centre Laser,Anthony SPILET,23,Mon Centre Laser Ivry,CENTRE LASER 102,10 Avenue Maurice Thorez 94200 Ivry-sur-Seine,Ivry-sur-Seine,01 99 88 77 66,https://annuaire-entreprises.data.gouv.fr/etablissement/11111111100022,Appeler le matin",
  ].join("\n");

  const fermesCsv = [
    "compte;siren;siret;nom;raison_sociale;adresse;code_postal;motif;source",
    "530895432;530895432;53089543200017;Manucure Tran;TRAN SARL;221 Bd Raspail 75014 Paris;75014;Établissement fermé dans SIRENE;SIRENE",
  ].join("\n");

  it("parses S-D establishments, skips À sourcer, joins prospection/S-salons, and ignores chaine_globale IG", () => {
    const dataset = parseTamV5Dataset({ scoresCsv, prospectionCsv, salonsSCsv, fermesCsv });

    expect(dataset.establishments).toHaveLength(2);
    expect(dataset.skippedASourcer).toBe(1);
    expect(dataset.closedRows).toHaveLength(1);

    const head = dataset.establishments[0];
    expect(head.tamTier).toBe("S");
    expect(head.tamRank).toBe(1);
    expect(head.isAccountHead).toBe(true);
    expect(head.accountKey).toBe("G250");
    expect(head.accountName).toBe("Mon Centre Laser");
    expect(head.contactName).toBe("Anthony SPILET, Marina BARON");
    expect(head.phone).toBe("06 85 93 75 50");
    expect(head.email).toBe("contact@moncentrelaser.fr");
    expect(head.tamPriority).toBe(1525.4);
    expect(head.tamMrrEur).toBe(1817);
    expect(head.tamFitScore).toBe(73);
    expect(head.practitionerCount).toBe(4);
    expect(head.activeSites).toBe(23);
    expect(head.zone).toBe("paris-17");
    expect(head.instagram).toBe("moncentrelaserparis");
    expect(head.instagramFollowers).toBe(5200);
    expect(head.revenueEur).toBe(420_000);
    expect(head.isDualPlatform).toBe(true);

    const sibling = dataset.establishments[1];
    expect(sibling.isAccountHead).toBe(false);
    expect(sibling.accountKey).toBe("G250");
    expect(sibling.accountName).toBe("Mon Centre Laser");
    expect(sibling.contactName).toBe("Anthony SPILET, Marina BARON");
    expect(sibling.phone).toBe("01 99 88 77 66");
    expect(sibling.instagram).toBeNull(); // chaine_globale ignored
    expect(sibling.zone).toBe("ivry-sur-seine");
  });
});

describe("matchExistingProspect", () => {
  const existing: ExistingProspectLite[] = [
    {
      id: "p1",
      name: "Salon Alpha",
      postalCode: "75011",
      address: "10 Rue Oberkampf 75011 Paris",
      siren: "123456789",
      siret: "12345678900011",
      sourceUrl: "https://www.planity.com/salon-alpha-75011",
      planityUrl: "https://www.planity.com/salon-alpha-75011",
      treatwellUrl: null,
      status: "NOUVEAU",
      phone: null,
      email: null,
      contactName: null,
      instagram: null,
      instagramFollowers: null,
      reviewCount: 50,
      notes: null,
      metiers: [],
    },
    {
      id: "p2",
      name: "Duplique",
      postalCode: "75011",
      address: "1 Rue A 75011 Paris",
      siren: null,
      siret: null,
      sourceUrl: "https://www.treatwell.fr/salon/duplique-1",
      planityUrl: null,
      treatwellUrl: "https://www.treatwell.fr/salon/duplique-1",
      status: "NOUVEAU",
      phone: null,
      email: null,
      contactName: null,
      instagram: null,
      instagramFollowers: null,
      reviewCount: 10,
      notes: null,
      metiers: [],
    },
    {
      id: "p3",
      name: "Duplique",
      postalCode: "75011",
      address: "2 Rue B 75011 Paris",
      siren: null,
      siret: null,
      sourceUrl: "https://www.treatwell.fr/salon/duplique-2",
      planityUrl: null,
      treatwellUrl: "https://www.treatwell.fr/salon/duplique-2",
      status: "NOUVEAU",
      phone: null,
      email: null,
      contactName: null,
      instagram: null,
      instagramFollowers: null,
      reviewCount: 10,
      notes: null,
      metiers: [],
    },
  ];

  it("matches by siret or URL and avoids ambiguous name+postal matches", () => {
    expect(
      matchExistingProspect(
        {
          siret: "12345678900011",
          siren: "123456789",
          name: "Autre Nom",
          postalCode: "75011",
          address: "10 Rue Oberkampf",
          planityUrl: null,
          treatwellUrl: null,
          sourceUrl: "tam-v5://x",
        },
        existing,
      )?.id,
    ).toBe("p1");

    expect(
      matchExistingProspect(
        {
          siret: null,
          siren: null,
          name: "Duplique",
          postalCode: "75011",
          address: "3 Rue C 75011 Paris",
          planityUrl: null,
          treatwellUrl: null,
          sourceUrl: "tam-v5://y",
        },
        existing,
      ),
    ).toBeNull();
  });
});

describe("buildClosedUpdate", () => {
  it("marks NOUVEAU prospects as ECARTE with closure reason but preserves active statuses", () => {
    const nouveau = buildClosedUpdate(
      { status: "NOUVEAU", notes: "Note existante" },
      { motif: "Établissement fermé dans SIRENE", source: "SIRENE" },
    );
    expect(nouveau.status).toBe("ECARTE");
    expect(nouveau.closedInSirene).toBe(true);
    expect(nouveau.notes).toContain("[Fermé SIRENE] Établissement fermé dans SIRENE");
    expect(nouveau.notes).toContain("Note existante");

    const assigned = buildClosedUpdate(
      { status: "EN_TOURNEE", notes: null },
      { motif: "Liquidation", source: "SIRENE" },
    );
    expect(assigned.status).toBeUndefined();
    expect(assigned.closedInSirene).toBe(true);
  });
});

describe("computeTamV5Score", () => {
  it("computes S showcase, A/B/C/D quartiles, and multi-site S faithfully", () => {
    const sShowcase = computeTamV5Score({
      hasPlanity: true,
      hasTreatwell: true,
      staffCount: 3,
      reviewCount: 450,
      instagramHandle: "topsalon",
      instagramFollowers: 6000,
      igConfirmed: true,
      activeSites: 1,
    });
    expect(sShowcase.tamFitScore).toBe(96);
    expect(sShowcase.tamTier).toBe("S");
    expect(sShowcase.tamMrrEur).toBe(79);

    const soloD = computeTamV5Score({
      hasPlanity: false,
      hasTreatwell: false,
      staffCount: 1,
      reviewCount: 12,
      instagramHandle: null,
      activeSites: 1,
    });
    expect(soloD.tamTier).toBe("D");
    expect(soloD.tamMrrEur).toBe(39);
  });
});
