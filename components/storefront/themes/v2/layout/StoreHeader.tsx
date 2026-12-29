'use client';

import React, { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, usePathname } from 'next/navigation';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import {
  Menu,
  Heart,
  ShoppingBag,
  User,
  ChevronDown,
  LogOut,
  Package,
  Search,
  X,
  ArrowRight,
  Leaf,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import PredictiveSearch from '@/components/search/PredictiveSearch';
import AnnouncementBar from './AnnouncementBar';
import { sanitizeCategorySlug } from '@/lib/categoryHelpers';
import { DEFAULT_FLORAL_PLACEHOLDER } from '@/lib/placeholderImage';
import { adaptCategoriesForNav } from '../../../shared/data-adapters/catalogAdapter';
import type {
  StorefrontCategory,
  StorefrontCustomer,
  StorefrontHeaderProps,
} from '../../../shared/contracts/storefront';

const MobileNav = dynamic(() => import('./MobileNav'), { ssr: false });

// Critically damped Apple-style spring defaults (no overshoot on utility UI)
const SPRING_SETTLE = { type: 'spring' as const, bounce: 0, duration: 0.35 };
const SPRING_SNAPPY = { type: 'spring' as const, bounce: 0, duration: 0.28 };

type NavKey = 'home' | 'shop' | 'blog' | 'about' | 'contact';

export default function StoreHeader({
  cartItemCount,
  onCartClick,
  onTrackClick,
  wishlistCount,
  onWishlistClick,
  searchQuery,
  onSearchChange,
  categories,
  selectedCategory = 'All',
  selectedSubcategory = '',
  onSelectCategory,
  onMenuToggle,
  storeName = 'The Indian Flowers',
  storeTagline = 'Fresh Indian Flowers for Every Occasion',
  storePhone = '+1 (909) 379-3678',
  customer,
  onCustomerChange,
}: StorefrontHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const headerShellRef = useRef<HTMLDivElement>(null);
  const accountDropdownRef = useRef<HTMLDivElement>(null);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [hasOpenedMobileMenu, setHasOpenedMobileMenu] = useState(false);
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);
  const [isShopOpen, setIsShopOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<NavKey | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const [internalCartCount, setInternalCartCount] = useState(0);
  const [internalWishlistCount, setInternalWishlistCount] = useState(0);
  const [internalSearch, setInternalSearch] = useState('');
  const [internalCategories, setInternalCategories] = useState<StorefrontCategory[]>([]);
  const [internalCustomer, setInternalCustomer] = useState<StorefrontCustomer | null>(null);

  // Determine active route indicator
  const activeRouteKey: NavKey = pathname?.startsWith('/shop') ||
    pathname?.startsWith('/product') ||
    pathname?.startsWith('/product-category')
    ? 'shop'
    : pathname?.startsWith('/blog')
    ? 'blog'
    : pathname?.startsWith('/about')
    ? 'about'
    : pathname?.startsWith('/contact')
    ? 'contact'
    : 'home';

  const pillKey: NavKey = isShopOpen ? 'shop' : hoveredNav || activeRouteKey;

  useEffect(() => {
    if (!categories || categories.length === 0) {
      fetch('/api/categories')
        .then((res) => res.json())
        .then((data) => {
          if (data && data.success && Array.isArray(data.data) && data.data.length > 0) {
            setInternalCategories(data.data);
          }
        })
        .catch(() => {});
    }
  }, [categories]);

  useEffect(() => {
    const syncCounts = () => {
      if (cartItemCount === undefined && typeof window !== 'undefined') {
        try {
          const stored = localStorage.getItem('cart') || localStorage.getItem('if_cart');
          const parsed = stored ? JSON.parse(stored) : [];
          setInternalCartCount(
            Array.isArray(parsed)
              ? parsed.reduce((sum: number, item: any) => sum + (Number(item.quantity) || 1), 0)
              : 0
          );
        } catch {
          setInternalCartCount(0);
        }
      }
      if (wishlistCount === undefined && typeof window !== 'undefined') {
        try {
          const stored = localStorage.getItem('if_wishlist');
          const parsed = stored ? JSON.parse(stored) : [];
          setInternalWishlistCount(Array.isArray(parsed) ? parsed.length : 0);
        } catch {
          setInternalWishlistCount(0);
        }
      }
    };

    syncCounts();
    window.addEventListener('cart-updated', syncCounts);
    window.addEventListener('wishlist-updated', syncCounts);
    window.addEventListener('storage', syncCounts);
    return () => {
      window.removeEventListener('cart-updated', syncCounts);
      window.removeEventListener('wishlist-updated', syncCounts);
      window.removeEventListener('storage', syncCounts);
    };
  }, [cartItemCount, wishlistCount]);

  useEffect(() => {
    const loadCustomer = () => {
      if (customer === undefined) {
        fetch('/api/customer/me')
          .then((res) => res.json())
          .then((data) => {
            if (data && data.success) {
              setInternalCustomer(data.customer || null);
            } else {
              setInternalCustomer(null);
            }
          })
          .catch(() => setInternalCustomer(null));
      }
    };
    loadCustomer();
    window.addEventListener('customer-auth-changed', loadCustomer);
    return () => window.removeEventListener('customer-auth-changed', loadCustomer);
  }, [customer]);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        accountDropdownRef.current &&
        !accountDropdownRef.current.contains(e.target as Node)
      ) {
        setIsAccountDropdownOpen(false);
      }
      if (headerShellRef.current && !headerShellRef.current.contains(e.target as Node)) {
        setIsShopOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAccountDropdownOpen(false);
        setIsShopOpen(false);
        setIsSearchOpen(false);
      }
      // Cmd/Ctrl + K opens Spotlight search
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsShopOpen(false);
        setIsAccountDropdownOpen(false);
        setIsSearchOpen(true);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Close menus on route change
  useEffect(() => {
    setIsShopOpen(false);
    setIsSearchOpen(false);
    setIsAccountDropdownOpen(false);
  }, [pathname]);

  const activeCartCount = cartItemCount !== undefined ? cartItemCount : internalCartCount;
  const activeWishlistCount = wishlistCount !== undefined ? wishlistCount : internalWishlistCount;
  const activeSearchQuery = searchQuery !== undefined ? searchQuery : internalSearch;
  const activeCategories = adaptCategoriesForNav(
    categories && categories.length > 0 ? categories : internalCategories
  );
  const activeCustomer = customer !== undefined ? customer : internalCustomer;

  const setMenuOpen = (next: boolean) => {
    if (next) setHasOpenedMobileMenu(true);
    setIsMobileMenuOpen(next);
    onMenuToggle?.(next);
  };

  const handleTrack = () => {
    if (onTrackClick) {
      onTrackClick();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('open-track-order'));
    }
  };

  const handleCart = () => {
    if (onCartClick) {
      onCartClick();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('open-cart'));
    }
  };

  const handleWishlist = () => {
    if (onWishlistClick) {
      onWishlistClick();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('open-wishlist'));
    }
  };

  const handleSearchChange = (val: string) => {
    if (onSearchChange) {
      onSearchChange(val);
    } else {
      setInternalSearch(val);
    }
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (activeSearchQuery.trim()) {
      router.push(`/shop?search=${encodeURIComponent(activeSearchQuery.trim())}`);
      setIsSearchOpen(false);
      setMenuOpen(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/customer/logout', { method: 'POST' });
    } finally {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('if_customer');
          window.dispatchEvent(new Event('customer-auth-changed'));
        } catch {}
      }
      setInternalCustomer(null);
      onCustomerChange?.(null);
      setIsAccountDropdownOpen(false);
      window.location.href = '/';
    }
  };

  const navItems: { key: NavKey; label: string; href: string }[] = [
    { key: 'home', label: 'Home', href: '/' },
    { key: 'shop', label: 'Shop', href: '/shop' },
    { key: 'blog', label: 'Blog', href: '/blog' },
    { key: 'about', label: 'About', href: '/about' },
    { key: 'contact', label: 'Contact', href: '/contact' },
  ];

  return (
    <MotionConfig reducedMotion="user">
      {/* Slim non-sticky Announcement Bar — scrolls away cleanly */}
      <div className="w-full relative z-30">
        <AnnouncementBar storePhone={storePhone} onTrackClick={handleTrack} />
      </div>

      {/* Floating Single-Row Frosted-Glass Pill Header (~64px desktop) */}
      <header
        ref={headerShellRef}
        className="sticky top-2 sm:top-3 z-40 w-full pointer-events-none px-3 sm:px-6"
      >
        <div className="max-w-[1360px] mx-auto relative">
          <div
            className={`pointer-events-auto h-14 sm:h-16 px-3 sm:px-5 rounded-full flex items-center justify-between gap-2 sm:gap-4 sf-v2-glass-pill ${
              isScrolled ? 'sf-v2-glass-pill-scrolled' : ''
            }`}
          >
            {/* Left: Mobile Menu + Brand Logo */}
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
              <button
                ref={menuTriggerRef}
                type="button"
                onClick={() => setMenuOpen(!isMobileMenuOpen)}
                aria-label="Toggle navigation menu"
                aria-expanded={isMobileMenuOpen}
                className="md:hidden sf-v2-press inline-flex items-center justify-center w-9 h-9 rounded-full text-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-brand-100)]/80 transition-colors cursor-pointer"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <BrandLogo
                storeName={storeName}
                storeTagline={storeTagline}
                size="sm"
                showTagline={false}
              />
            </div>

            {/* Center: Single-Line Navigation with Spring Sliding Pill */}
            <nav
              aria-label="Primary Storefront Navigation"
              onMouseLeave={() => setHoveredNav(null)}
              className="hidden md:flex items-center gap-0.5 lg:gap-1"
            >
              {navItems.map((item) => {
                const isActive = pillKey === item.key;
                if (item.key === 'shop') {
                  return (
                    <div key={item.key} className="relative">
                      <button
                        type="button"
                        onMouseEnter={() => setHoveredNav('shop')}
                        onClick={() => {
                          setIsSearchOpen(false);
                          setIsAccountDropdownOpen(false);
                          setIsShopOpen((prev) => !prev);
                        }}
                        aria-expanded={isShopOpen}
                        aria-haspopup="true"
                        className={`relative sf-v2-press px-3.5 lg:px-4 py-2 rounded-full text-[13px] font-semibold tracking-[-0.01em] inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                          isActive
                            ? 'text-[var(--sf-v2-brand-950)]'
                            : 'text-[var(--sf-v2-text-muted)] hover:text-[var(--sf-v2-brand-950)]'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sf-v2-nav-pill"
                            transition={SPRING_SETTLE}
                            className="absolute inset-0 rounded-full bg-[var(--sf-v2-brand-100)] -z-10"
                          />
                        )}
                        <span>{item.label}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isShopOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  );
                }

                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    onMouseEnter={() => setHoveredNav(item.key)}
                    onClick={() => {
                      setIsShopOpen(false);
                      if (item.key === 'home') onSelectCategory?.('All');
                    }}
                    className={`relative sf-v2-press px-3.5 lg:px-4 py-2 rounded-full text-[13px] font-semibold tracking-[-0.01em] whitespace-nowrap transition-colors ${
                      isActive
                        ? 'text-[var(--sf-v2-brand-950)]'
                        : 'text-[var(--sf-v2-text-muted)] hover:text-[var(--sf-v2-brand-950)]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="sf-v2-nav-pill"
                        transition={SPRING_SETTLE}
                        className="absolute inset-0 rounded-full bg-[var(--sf-v2-brand-100)] -z-10"
                      />
                    )}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* Right: Minimal Utility Controls */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {/* Spotlight Search Trigger */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_SNAPPY}
                onClick={() => {
                  setIsShopOpen(false);
                  setIsAccountDropdownOpen(false);
                  setIsSearchOpen(true);
                }}
                aria-label="Search products"
                className="inline-flex items-center gap-2 h-9 px-2.5 lg:px-3.5 rounded-full text-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-brand-100)]/80 transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                <span className="hidden lg:inline text-[12px] font-medium text-[var(--sf-v2-text-muted)]">
                  Search
                </span>
              </motion.button>

              {/* Account Menu */}
              <div className="hidden sm:block relative" ref={accountDropdownRef}>
                {activeCustomer ? (
                  <>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => {
                        setIsShopOpen(false);
                        setIsAccountDropdownOpen((prev) => !prev);
                      }}
                      aria-expanded={isAccountDropdownOpen}
                      aria-haspopup="menu"
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] font-semibold text-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-brand-100)]/80 transition-colors cursor-pointer"
                    >
                      <User className="w-4 h-4 text-[var(--sf-v2-brand-700)]" aria-hidden="true" />
                      <span className="hidden lg:inline max-w-[84px] truncate">
                        {activeCustomer.name?.split(' ')[0] || 'Account'}
                      </span>
                    </motion.button>

                    <AnimatePresence>
                      {isAccountDropdownOpen && (
                        <motion.div
                          role="menu"
                          initial={{ opacity: 0, y: -6, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.97 }}
                          transition={SPRING_SNAPPY}
                          style={{ transformOrigin: 'top right' }}
                          className="absolute right-0 top-full mt-3 w-52 rounded-2xl p-1.5 z-50 sf-v2-glass-panel"
                        >
                          <Link
                            href="/account"
                            role="menuitem"
                            onClick={() => setIsAccountDropdownOpen(false)}
                            className="sf-v2-press flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[var(--sf-v2-text)] hover:bg-[var(--sf-v2-brand-100)] hover:text-[var(--sf-v2-brand-950)] transition-colors"
                          >
                            <User className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>My Account &amp; Orders</span>
                          </Link>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setIsAccountDropdownOpen(false);
                              handleTrack();
                            }}
                            className="sf-v2-press w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[var(--sf-v2-text)] hover:bg-[var(--sf-v2-brand-100)] hover:text-[var(--sf-v2-brand-950)] text-left cursor-pointer transition-colors"
                          >
                            <Package className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Track Order</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleSignOut}
                            className="sf-v2-press w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[var(--sf-v2-rose-700)] hover:bg-[var(--sf-v2-rose-100)] text-left cursor-pointer transition-colors"
                          >
                            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Sign Out</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </>
                ) : (
                  <Link
                    href="/login"
                    className="sf-v2-press inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] font-semibold text-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-brand-100)]/80 whitespace-nowrap transition-colors"
                  >
                    <User className="w-4 h-4 text-[var(--sf-v2-brand-700)]" aria-hidden="true" />
                    <span className="hidden lg:inline">Sign In</span>
                  </Link>
                )}
              </div>

              {/* Wishlist */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={handleWishlist}
                aria-label={`Open wishlist (${activeWishlistCount} items)`}
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-full text-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-rose-100)]/80 hover:text-[var(--sf-v2-rose-700)] transition-colors cursor-pointer"
              >
                <Heart className="w-4 h-4" aria-hidden="true" />
                {activeWishlistCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--sf-v2-rose-700)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {activeWishlistCount}
                  </span>
                )}
              </motion.button>

              {/* Cart Pill */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                transition={SPRING_SNAPPY}
                onClick={handleCart}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[var(--sf-v2-brand-950)] hover:bg-[var(--sf-v2-brand-900)] text-white text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Cart</span>
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--sf-v2-rose-700)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {activeCartCount}
                </span>
              </motion.button>
            </div>
          </div>

          {/* Interruptible Spring Shop Mega-Menu (All Categories + Thumbnails) */}
          <AnimatePresence>
            {isShopOpen && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={SPRING_SETTLE}
                style={{ transformOrigin: 'top center' }}
                className="hidden md:block pointer-events-auto absolute left-0 right-0 top-full mt-2.5 rounded-3xl p-5 sf-v2-glass-panel z-50"
              >
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--sf-v2-border-warm)]/70">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--sf-v2-rose-700)]">
                      Fresh From India
                    </p>
                    <h2 className="text-base font-bold tracking-[-0.02em] text-[var(--sf-v2-brand-950)]">
                      Browse All Categories
                    </h2>
                  </div>
                  <Link
                    href="/shop"
                    onClick={() => {
                      setIsShopOpen(false);
                      onSelectCategory?.('all');
                    }}
                    className="sf-v2-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--sf-v2-brand-950)] text-white text-xs font-semibold hover:bg-[var(--sf-v2-brand-900)] transition-colors"
                  >
                    <span>Shop All Products</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {activeCategories.map((cat) => {
                    const catSlug = cat.slug || sanitizeCategorySlug(cat.name);
                    const imgSrc = cat.image || DEFAULT_FLORAL_PLACEHOLDER;
                    return (
                      <Link
                        key={cat._id || catSlug}
                        href={`/product-category/${catSlug}`}
                        onClick={() => {
                          setIsShopOpen(false);
                          onSelectCategory?.(cat.name);
                        }}
                        className="group sf-v2-press flex items-center gap-3 p-2 rounded-2xl hover:bg-[var(--sf-v2-brand-100)]/70 transition-colors"
                      >
                        <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-[var(--sf-v2-brand-50)] shrink-0 border border-[var(--sf-v2-border-warm)]/60">
                          {imgSrc ? (
                            <Image
                              src={imgSrc}
                              alt={cat.name}
                              fill
                              sizes="44px"
                              className="object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[var(--sf-v2-brand-700)]">
                              <Leaf className="w-4 h-4" aria-hidden="true" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[13px] font-semibold text-[var(--sf-v2-brand-950)] truncate leading-snug">
                            {cat.name}
                          </span>
                          {Array.isArray(cat.subcategories) && cat.subcategories.length > 0 && (
                            <span className="block text-[11px] text-[var(--sf-v2-text-muted)] truncate">
                              {cat.subcategories.length} subcategories
                            </span>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* Spotlight-Style Expandable Search Overlay */}
      <AnimatePresence>
        {isSearchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-[#0b3b24]/30 backdrop-blur-sm flex items-start justify-center pt-16 sm:pt-24 px-4"
            onClick={() => setIsSearchOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.97 }}
              transition={SPRING_SETTLE}
              style={{ transformOrigin: 'top center' }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl rounded-3xl p-4 sm:p-5 sf-v2-glass-panel"
            >
              <div className="flex items-center justify-between mb-3 px-1">
                <span className="text-xs font-semibold text-[var(--sf-v2-text-muted)] tracking-wide">
                  Search fresh garlands, jasmine strings, pooja leaves &amp; more
                </span>
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  aria-label="Close search"
                  className="sf-v2-press inline-flex items-center justify-center w-8 h-8 rounded-full text-[var(--sf-v2-text-muted)] hover:bg-[var(--sf-v2-brand-100)] hover:text-[var(--sf-v2-brand-950)] cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <PredictiveSearch
                initialQuery={activeSearchQuery}
                onQueryChange={handleSearchChange}
                onClose={() => setIsSearchOpen(false)}
                placeholder="Search fresh flowers, garlands, pooja leaves..."
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {hasOpenedMobileMenu && (
        <MobileNav
          isOpen={isMobileMenuOpen}
          onClose={() => setMenuOpen(false)}
          triggerRef={menuTriggerRef}
          categories={activeCategories}
          customer={activeCustomer}
          storeName={storeName}
          storeTagline={storeTagline}
          storePhone={storePhone}
          searchQuery={activeSearchQuery}
          onSearchChange={handleSearchChange}
          onSearchSubmit={handleSearchSubmit}
          onSelectCategory={onSelectCategory}
          onTrackClick={handleTrack}
          onSignOut={handleSignOut}
        />
      )}
    </MotionConfig>
  );
}
