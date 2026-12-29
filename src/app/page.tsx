
import Navbar from "@/features/home/ui/Navbar";
import Hero from "@/features/home/ui/Hero";
import Features from "@/features/home/ui/Features";
import FAQ from "@/features/home/ui/FAQ";
import Footer from "@/features/home/ui/Footer";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main>
        <Hero />
        <Features />
        <FAQ />
      </main>
      <Footer />
    </div>
  );
}
