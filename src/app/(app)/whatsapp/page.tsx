import { InboxView } from "@/components/InboxView";
export default function WhatsappPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { return <InboxView searchParams={searchParams} channel="whatsapp" />; }
