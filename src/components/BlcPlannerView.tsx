import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  BlcBookIndexEntry,
  BlcBookIndexSource,
  BlcLiteralPartSize,
  BlcPlan,
} from '../types/blc';
import { BlcSetupWizard } from './BlcSetupWizard';
import { BlcSessionDashboard } from './BlcSessionDashboard';
import { clearLegacyLocalBlcCache, deleteBlcBookPages } from '../utils/blcLiteralStorage';
import { buildBookIndexFromPlan } from '../utils/blcBookParser';
import {
  buildFirestoreErrorInfo,
  db,
  OperationType,
  sanitizeForFirestore,
} from '../lib/firebase';
import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';

function sortPlansNewestFirst(list: BlcPlan[]): BlcPlan[] {
  return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

interface BlcPlannerViewProps {
  linkedPlanId?: string;
  linkedBookTitle?: string;
  linkedBookAuthor?: string;
  onPlansChange?: (plans: BlcPlan[]) => void;
  onSelectPlan?: (plan: BlcPlan) => void;
}

export const BlcPlannerView: React.FC<BlcPlannerViewProps> = ({
  linkedPlanId,
  linkedBookTitle,
  linkedBookAuthor,
  onPlansChange,
  onSelectPlan,
}) => {
  const { user, authReady, isSigningIn, authError, isBlcAuthorized, signInWithGoogle, signOutUser } =
    useAuth();

  const [plans, setPlans] = useState<BlcPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(linkedPlanId || null);

  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState<boolean>(false);
  const [hasLoadedCloudOnce, setHasLoadedCloudOnce] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    clearLegacyLocalBlcCache();
  }, []);

  const persistPlanToCloud = useCallback(
    async (plan: BlcPlan) => {
      if (!user || !isBlcAuthorized) return;
      const payload: BlcPlan = {
        ...plan,
        userId: plan.userId || user.uid,
      };
      try {
        await setDoc(doc(db, 'blcPlans', plan.id), sanitizeForFirestore(payload), { merge: true });
        setCloudError(null);
      } catch (err: any) {
        const info = buildFirestoreErrorInfo(err, OperationType.WRITE, `blcPlans/${plan.id}`);
        console.error('Firestore Error: ', JSON.stringify(info));
        setCloudError(err?.message || 'Could not save BLC plan to Firebase.');
      }
    },
    [user, isBlcAuthorized]
  );

  const backfilledBookIndexIdsRef = useRef<Set<string>>(new Set());

  const hydrateAndBackfillBookIndexes = useCallback(
    (rawPlans: BlcPlan[]): BlcPlan[] => {
      return rawPlans.map(plan => {
        if (plan.bookIndex && plan.bookIndex.length > 0) {
          return plan;
        }
        const computed = buildBookIndexFromPlan(plan);
        if (computed.length === 0) {
          return plan;
        }
        if (user && isBlcAuthorized && !backfilledBookIndexIdsRef.current.has(plan.id)) {
          backfilledBookIndexIdsRef.current.add(plan.id);
          void setDoc(
            doc(db, 'blcPlans', plan.id),
            sanitizeForFirestore({
              bookIndex: computed,
              bookIndexSource: 'sessions_fallback',
            }),
            { merge: true }
          ).catch(() => {});
        }
        return { ...plan, bookIndex: computed, bookIndexSource: 'sessions_fallback' };
      });
    },
    [user, isBlcAuthorized]
  );

  const manualRefreshCloud = useCallback(async () => {
    if (!user || !isBlcAuthorized) return;
    setIsSyncingCloud(true);
    setCloudError(null);
    try {
      const snapshot = await getDocsFromServer(collection(db, 'blcPlans'));
      const cloudPlans: BlcPlan[] = [];
      snapshot.forEach(d => {
        const data = d.data() as BlcPlan;
        if (data && data.id && (!data.userId || data.userId === user.uid)) {
          cloudPlans.push(data);
        }
      });
      const sorted = hydrateAndBackfillBookIndexes(sortPlansNewestFirst(cloudPlans));
      setPlans(sorted);
      setSelectedPlanId(prev => {
        if (prev && sorted.some(p => p.id === prev)) return prev;
        return sorted[0]?.id || null;
      });
    } catch (err: any) {
      const info = buildFirestoreErrorInfo(err, OperationType.LIST, 'blcPlans');
      console.error('Firestore Error: ', JSON.stringify(info));
      setCloudError(err?.message || 'Could not fetch saved BLCs from Firebase.');
    } finally {
      setHasLoadedCloudOnce(true);
      setIsSyncingCloud(false);
    }
  }, [user, isBlcAuthorized, hydrateAndBackfillBookIndexes]);

  // Real-time Firestore listener bound strictly to authorized Firebase Auth session (database-only)
  useEffect(() => {
    if (!authReady || !user || !isBlcAuthorized) {
      setPlans([]);
      setSelectedPlanId(null);
      setHasLoadedCloudOnce(false);
      setIsSyncingCloud(false);
      return;
    }

    clearLegacyLocalBlcCache();
    setIsSyncingCloud(true);
    setCloudError(null);

    const plansCol = collection(db, 'blcPlans');
    const unsubscribe = onSnapshot(
      plansCol,
      snapshot => {
        const cloudPlans: BlcPlan[] = [];
        snapshot.forEach(d => {
          const data = d.data() as BlcPlan;
          if (data && data.id && (!data.userId || data.userId === user.uid)) {
            cloudPlans.push(data);
          }
        });

        const sorted = hydrateAndBackfillBookIndexes(sortPlansNewestFirst(cloudPlans));
        setPlans(sorted);
        onPlansChange?.(sorted);
        setSelectedPlanId(prev => {
          if (linkedPlanId && sorted.some(p => p.id === linkedPlanId)) return linkedPlanId;
          if (prev && sorted.some(p => p.id === prev)) return prev;
          return sorted[0]?.id || null;
        });
        setHasLoadedCloudOnce(true);
        setIsSyncingCloud(false);
      },
      error => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, 'blcPlans');
        console.error('Firestore Error: ', JSON.stringify(info));
        setCloudError(
          error.message || 'Missing permission or connectivity error loading saved BLCs.'
        );
        setHasLoadedCloudOnce(true);
        setIsSyncingCloud(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, isBlcAuthorized, hydrateAndBackfillBookIndexes, linkedPlanId, onPlansChange]);

  useEffect(() => {
    if (linkedPlanId && plans.some(p => p.id === linkedPlanId)) {
      setSelectedPlanId(linkedPlanId);
      setIsCreatingNew(false);
    } else if (linkedBookTitle && hasLoadedCloudOnce && !linkedPlanId) {
      setIsCreatingNew(true);
    }
  }, [linkedPlanId, linkedBookTitle, hasLoadedCloudOnce, plans]);

  const activePlan = plans.find(p => p.id === selectedPlanId) || plans[0] || null;

  const handlePlanGenerated = (newPlan: BlcPlan) => {
    const withIndex: BlcPlan =
      newPlan.bookIndex && newPlan.bookIndex.length > 0
        ? newPlan
        : {
            ...newPlan,
            bookIndex: buildBookIndexFromPlan(newPlan),
            bookIndexSource: 'sessions_fallback',
          };
    const planWithOwner: BlcPlan = user ? { ...withIndex, userId: user.uid } : withIndex;
    setPlans(prev => [planWithOwner, ...prev.filter(p => p.id !== planWithOwner.id)]);
    setSelectedPlanId(planWithOwner.id);
    setIsCreatingNew(false);
    void persistPlanToCloud(planWithOwner);
  };

  const handleToggleSessionComplete = (planId: string, sessionNumber: number) => {
    let updatedPlan: BlcPlan | null = null;
    setPlans(prev =>
      prev.map(plan => {
        if (plan.id !== planId) return plan;
        updatedPlan = {
          ...plan,
          updatedAt: Date.now(),
          sessions: plan.sessions.map(s =>
            s.sessionNumber === sessionNumber ? { ...s, completed: !s.completed } : s
          ),
        };
        return updatedPlan;
      })
    );
    if (updatedPlan) {
      void persistPlanToCloud(updatedPlan);
    }
  };

  const handleUpdateSessionNotes = (planId: string, sessionNumber: number, notes: string) => {
    let updatedPlan: BlcPlan | null = null;
    setPlans(prev =>
      prev.map(plan => {
        if (plan.id !== planId) return plan;
        updatedPlan = {
          ...plan,
          updatedAt: Date.now(),
          sessions: plan.sessions.map(s =>
            s.sessionNumber === sessionNumber ? { ...s, facilitatorNotes: notes } : s
          ),
        };
        return updatedPlan;
      })
    );
    if (updatedPlan) {
      void persistPlanToCloud(updatedPlan);
    }
  };

  const handleUpdatePartSize = (planId: string, literalPartSize: BlcLiteralPartSize) => {
    let updatedPlan: BlcPlan | null = null;
    setPlans(prev =>
      prev.map(plan => {
        if (plan.id !== planId) return plan;
        updatedPlan = {
          ...plan,
          updatedAt: Date.now(),
          config: {
            ...plan.config,
            includeLiteralText: true,
            literalPartSize,
          },
        };
        return updatedPlan;
      })
    );
    if (updatedPlan) {
      void persistPlanToCloud(updatedPlan);
    }
  };

  const handleUpdateSessionChapters = (
    planId: string,
    sessionNumber: number,
    chaptersCovered: string[]
  ) => {
    if (!chaptersCovered || chaptersCovered.length === 0) return;
    let updatedPlan: BlcPlan | null = null;
    setPlans(prev =>
      prev.map(plan => {
        if (plan.id !== planId) return plan;
        updatedPlan = {
          ...plan,
          updatedAt: Date.now(),
          sessions: plan.sessions.map(s =>
            s.sessionNumber === sessionNumber ? { ...s, chaptersCovered } : s
          ),
        };
        return updatedPlan;
      })
    );
    if (updatedPlan) {
      void persistPlanToCloud(updatedPlan);
    }
  };

  const handleUpdateBookIndex = useCallback(
    (planId: string, bookIndex: BlcBookIndexEntry[], bookIndexSource: BlcBookIndexSource) => {
      if (!bookIndex || bookIndex.length === 0) return;
      let updatedPlan: BlcPlan | null = null;
      setPlans(prev =>
        prev.map(plan => {
          if (plan.id !== planId) return plan;
          updatedPlan = {
            ...plan,
            bookIndex,
            bookIndexSource,
            updatedAt: Date.now(),
          };
          return updatedPlan;
        })
      );
      if (updatedPlan) {
        void persistPlanToCloud(updatedPlan);
      }
    },
    [persistPlanToCloud]
  );

  const handleDeletePlan = async (planId: string) => {
    await deleteBlcBookPages(planId);
    if (user && isBlcAuthorized) {
      try {
        await deleteDoc(doc(db, 'blcPlans', planId));
      } catch (err) {
        const info = buildFirestoreErrorInfo(err, OperationType.DELETE, `blcPlans/${planId}`);
        console.error('Firestore Error: ', JSON.stringify(info));
      }
    }

    const remaining = plans.filter(p => p.id !== planId);
    setPlans(remaining);
    if (selectedPlanId === planId) {
      setSelectedPlanId(remaining.length > 0 ? remaining[0].id : null);
    }
    if (remaining.length === 0) {
      setIsCreatingNew(true);
    }
  };

  // 1. Loading State
  if (!authReady) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white border border-neutral-200 rounded-2xl text-center space-y-4">
        <Loader2 className="w-8 h-8 text-black animate-spin mx-auto" />
        <p className="text-sm text-neutral-600">Verifying authorization status...</p>
      </div>
    );
  }

  // 2. Unauthenticated State: Sign In Required
  if (!user) {
    return (
      <div className="max-w-lg mx-auto my-12 sm:my-16 p-6 sm:p-8 bg-white border border-neutral-200 rounded-2xl text-center space-y-6">
        <div className="w-12 h-12 rounded-xl bg-black text-white flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-white" />
        </div>
        <div className="space-y-2">
          <h3 className="font-bold text-2xl text-black">
            Book Learning Circle Planner
          </h3>
          <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed max-w-sm mx-auto">
            Access to the BLC Session Planner is restricted. Please sign in with an authorized Google account to view and create learning circles.
          </p>
        </div>

        {authError && (
          <div className="p-3 bg-neutral-100 border border-black rounded-lg text-xs text-black text-left">
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={signInWithGoogle}
          disabled={isSigningIn}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-black hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
        >
          {isSigningIn ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : (
            <LogIn className="w-4 h-4 text-white" />
          )}
          <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
        </button>
      </div>
    );
  }

  // 3. Authenticated but Unauthorized Account
  if (!isBlcAuthorized) {
    return (
      <div className="max-w-lg mx-auto my-12 sm:my-16 p-6 sm:p-8 bg-white border border-black rounded-2xl text-center space-y-6">
        <div className="w-12 h-12 rounded-xl bg-neutral-100 text-black flex items-center justify-center mx-auto border border-neutral-300">
          <ShieldAlert className="w-6 h-6 text-black" />
        </div>
        <div className="space-y-2">
          <h3 className="font-bold text-2xl text-black">
            Access Restricted
          </h3>
          <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
            The signed-in account <span className="font-semibold text-black">({user.email})</span> is not authorized to access the BLC Planner.
          </p>
          <p className="text-xs text-neutral-500">
            If you manage reading circles under an authorized account, please switch accounts below.
          </p>
        </div>

        {authError && (
          <div className="p-3 bg-neutral-100 border border-black rounded-lg text-xs text-black text-left">
            {authError}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={isSigningIn}
            className="flex-1 min-h-[42px] py-2 px-3 rounded-xl bg-black hover:bg-neutral-800 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-4 h-4 text-white" />
            <span>Switch Google Account</span>
          </button>
          <button
            type="button"
            onClick={signOutUser}
            className="min-h-[42px] py-2 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-black border border-neutral-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-neutral-700" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  // 4. Authorized User: Render BLC Planner
  const renderCloudErrorBanner = () => {
    if (!cloudError) return null;
    return (
      <div className="mb-4 p-3.5 rounded-xl bg-neutral-100 border border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-black">
        <div className="flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-black shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-semibold block">Could not load saved BLCs from Firebase</span>
            <span className="text-[11px] text-neutral-700 break-words">{cloudError}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={manualRefreshCloud}
          disabled={isSyncingCloud}
          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-black hover:bg-neutral-200 text-xs font-semibold text-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
          <span>Retry Load</span>
        </button>
      </div>
    );
  };

  if ((!hasLoadedCloudOnce || isSyncingCloud) && plans.length === 0 && !isCreatingNew && !cloudError) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white border border-neutral-200 rounded-2xl text-center space-y-4">
        <Loader2 className="w-8 h-8 text-black animate-spin mx-auto" />
        <p className="text-sm text-neutral-600">
          Loading your saved Book Learning Circles from database...
        </p>
      </div>
    );
  }

  if (isCreatingNew || !activePlan) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {renderCloudErrorBanner()}
        <BlcSetupWizard
          onPlanGenerated={handlePlanGenerated}
          onCancel={plans.length > 0 ? () => setIsCreatingNew(false) : undefined}
          hasExistingPlans={plans.length > 0}
          initialBookTitle={linkedBookTitle}
          initialAuthor={linkedBookAuthor}
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {renderCloudErrorBanner()}

      {/* Clean Organized Planner Workspace Header (hidden during print) */}
      <section className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-neutral-200">
        <div className="space-y-1">
          <h1 className="font-bold text-3xl sm:text-4xl tracking-tight text-black leading-tight">
            Planner
          </h1>
          <p className="text-sm text-neutral-600">
            Organize reading circles, weekly session schedules, and facilitator notes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={manualRefreshCloud}
            disabled={isSyncingCloud}
            title="Refresh saved circles"
            className="min-h-[44px] px-3.5 rounded-lg border border-neutral-300 bg-white hover:border-black text-xs font-semibold text-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCreatingNew(true)}
            className="min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-black hover:bg-neutral-800 rounded-lg transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-white" />
            <span>New Circle</span>
          </button>
        </div>
      </section>

      {/* Clean Circles Switcher Bar */}
      <div className="no-print flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none touch-pan-x">
        {plans.map(plan => {
          const isSelected = plan.id === activePlan.id;
          const done = plan.sessions.filter(s => s.completed).length;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => {
                setSelectedPlanId(plan.id);
                onSelectPlan?.(plan);
              }}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
                isSelected
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-black border-neutral-300 hover:border-black'
              }`}
            >
              <BookMarked className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-neutral-500'}`} />
              <span className="max-w-[160px] sm:max-w-[200px] truncate">{plan.bookTitle}</span>
              <span
                className={`text-[11px] tabular-nums ${
                  isSelected ? 'text-neutral-300' : 'text-neutral-500'
                }`}
              >
                {done}/{plan.sessions.length}
              </span>
            </button>
          );
        })}
      </div>

      <BlcSessionDashboard
        plan={activePlan}
        onToggleSessionComplete={handleToggleSessionComplete}
        onUpdateSessionNotes={handleUpdateSessionNotes}
        onDeletePlan={handleDeletePlan}
        onUpdatePartSize={handleUpdatePartSize}
        onSyncSessionChapters={handleUpdateSessionChapters}
        onUpdateBookIndex={handleUpdateBookIndex}
      />
    </div>
  );
};
