import type { AnnexAId, TimelineType } from "../types/audit";

interface AnnexAControl {
  domain: "Organizational" | "Physical" | "Technological";
  title: string;
  timelineType: TimelineType;
}

// ISO/IEC 27001:2022 Annex A reference titles. Timeline defaults are workbench
// choices and may be overridden for the specific activity under review.
export const ANNEX_A = {
  "A.5.3":  { domain: "Organizational", title: "Segregation of duties", timelineType: "Preventive" },
  "A.5.15": { domain: "Organizational", title: "Access control", timelineType: "Preventive" },
  "A.5.18": { domain: "Organizational", title: "Access rights", timelineType: "Preventive" },
  "A.5.19": { domain: "Organizational", title: "Information security in supplier relationships", timelineType: "Preventive" },
  "A.5.29": { domain: "Organizational", title: "Information security during disruption", timelineType: "Corrective" },
  "A.5.37": { domain: "Organizational", title: "Documented operating procedures", timelineType: "Preventive" },
  "A.7.5":  { domain: "Physical", title: "Protecting against physical and environmental threats", timelineType: "Preventive" },
  "A.8.2":  { domain: "Technological", title: "Privileged access rights", timelineType: "Preventive" },
  "A.8.5":  { domain: "Technological", title: "Secure authentication", timelineType: "Preventive" },
  "A.8.7":  { domain: "Technological", title: "Protection against malware", timelineType: "Preventive" },
  "A.8.8":  { domain: "Technological", title: "Management of technical vulnerabilities", timelineType: "Preventive" },
  "A.8.13": { domain: "Technological", title: "Information backup", timelineType: "Corrective" },
  "A.8.15": { domain: "Technological", title: "Logging", timelineType: "Detective" },
  "A.8.20": { domain: "Technological", title: "Networks security", timelineType: "Preventive" },
  "A.8.22": { domain: "Technological", title: "Segregation of networks", timelineType: "Preventive" },
  "A.8.24": { domain: "Technological", title: "Use of cryptography", timelineType: "Preventive" },
} as const satisfies Record<AnnexAId, AnnexAControl>;
