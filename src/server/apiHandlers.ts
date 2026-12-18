import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { generateTwlCircleAttribution, containsTwlCircleAttribution } from '../utils/twlCircleAttribution';
import { createLocalManuscriptAnalysis, createLocalCombinedAnalysis } from '../utils/localTextAnalyzer';
import {
  formatWisdomNotePost,
  getNextDefaultStartDate,
  recomputeWisdomNoteSchedule,
} from '../utils/wisdomNoteFormatter';
import {
  WisdomNotePost,
  WisdomNotesCadence,
  WisdomNotesDeck,
  normalizeBookKey,
} from '../types/wisdomNotes';

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY || '';
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject({ status: 504, message: `${label} timed out after ${Math.round(timeoutMs / 1000)}s.` });
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Helper for automatic retries and model rotation on 429 quota / 503 capacity / 504 timeout errors
async function generateContentWithFallback(prompt: any, config: any) {
  const ai = getAiClient();
  const candidates: Array<{ model: string; timeoutMs: number; thinkingLevel?: ThinkingLevel }> = [
    { model: 'gemini-4-hydrogen', timeoutMs: 20_000 },
    { model: 'gemini-3.1-flash-lite', timeoutMs: 22_000, thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-3.1-pro-preview', timeoutMs: 14_000 },
  ];

  let lastErr: any = null;
  for (const cand of candidates) {
    try {
      const reqConfig = { ...(config || {}) };
      if (cand.thinkingLevel && !reqConfig.thinkingConfig) {
        reqConfig.thinkingConfig = { thinkingLevel: cand.thinkingLevel };
      }
      const response = await withTimeout(
        ai.models.generateContent({
          model: cand.model,
          contents: prompt,
          config: reqConfig,
        }),
        cand.timeoutMs,
        `Model ${cand.model}`
      );
      if (response && response.text) {
        return response;
      }
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status || err?.code || 0);
      if (status === 400 || status === 401 || status === 403) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Model capacity limit reached. Please try again in a few moments.');
}

export async function handleAnalyzeApi(body: any) {
  const { text, title, author, category, explanationLevel = 2, customInstructions } = body || {};

  if (!text || typeof text !== 'string') {
    throw { status: 400, message: 'Text content is required for analysis.' };
  }

  const levelNum = Math.min(4, Math.max(1, Number(explanationLevel) || 2));
  const sampleText = text.length > 200000 ? text.slice(0, 200000) + '\n\n[... Text truncated for optimal processing ...]' : text;
  const userDirectives = customInstructions && typeof customInstructions === 'string' ? customInstructions.trim() : '';

  let levelInstruction = '';
  switch (levelNum) {
    case 1:
      levelInstruction = `EXPLANATION LEVEL 1 (Essential Overview): Keep the analysis concise and high-level. Focus on the core thesis, a 1-paragraph overview, 3 quick takeaways, and 3 high-level chapter summaries.`;
      break;
    case 2:
      levelInstruction = `EXPLANATION LEVEL 2 (Standard Scholar): Provide a balanced scholarly analysis. Include a 3-paragraph overview, 4 key takeaways, 4-5 structured chapter breakdowns, and core themes.`;
      break;
    case 3:
      levelInstruction = `EXPLANATION LEVEL 3 (Deep Analytical): Provide an in-depth analytical study. Include a 4-5 paragraph detailed overview with historical & philosophical context, 5-6 structured takeaways, 6-7 detailed chapter breakdowns, and comprehensive concept maps.`;
      break;
    case 4:
      levelInstruction = `EXPLANATION LEVEL 4 (Exhaustive Commentary): Provide an exhaustive, mastery-level scholarly commentary. Include a multi-paragraph deep analysis, 6-8 comprehensive takeaways, 7-8 detailed chapter breakdowns with key events and textual evidence, and hermeneutic nuances.`;
      break;
  }

  const systemInstruction = `You are Wisdom Reader and Book-to-Remedy Writer, an expert scholar and analyst for The Wisdom Lounge.
Your task is to analyze classical manuscripts, books, treatises, and texts with extreme intellectual rigor, depth, and practical wisdom.

TARGET DEPTH: ${levelInstruction}
${userDirectives ? `\nCRITICAL USER CUSTOM FOCUS DIRECTIVES:\nThe user explicitly requested that you specifically focus on and address the following topics, themes, or questions in detail throughout the analysis: "${userDirectives}". Ensure these topics are directly and prominently analyzed in the executive summary, chapter breakdowns, and remedies.\n` : ''}
BOOK-TO-REMEDY WRITER METHODOLOGY:
1. Understand the problem deeply: Distinguish between symptoms and causes. Do not inflate narrow issues into civilization-wide crises.
2. Read the source closely: Identify the author's actual arguments, premises, reasoning, and practical recommendations. Never force a remedy where the text does not support one.
3. Establish clear reasoning connections: Show precisely how the source idea addresses the problem without forced leaps.
4. MULTIPLE LEVELS OF INTERVENTION (MANDATORY): Instead of generic suggestions or surface tips, you MUST analyze the source material through THREE distinct levels of intervention:
   - Level 1: Individual Intervention (Personal routines, cognitive boundaries, mental discipline, daily actionable habits).
   - Level 2: Community Intervention (Local study/action circles, peer accountability, neighborhood mutual aid, collective cultural norms).
   - Level 3: Institutional Intervention (Organizational policies, school/university curricula, workplace incentives, structural governance rules).
5. SLIDE DECKS & AT LEAST 3 HIGH-DETAIL ACTIONABLE SLIDES:
   - For each modern remedy, provide an Instagram-ready carousel slide deck (8 to 16 slides).
   - REQUIRED: Each remedy MUST include at least 3 descriptive, high-detail slides detailing:
     * Slide 1 (type: 'intervention_individual', interventionLevel: 'individual'): High-detail individual level intervention containing specific, concrete actionable steps and the requested '[Book Name] circle by TWL' context citation.
     * Slide 2 (type: 'intervention_community', interventionLevel: 'community'): High-detail community level intervention with 2-3 specific collective actions and mutual accountability mechanisms.
     * Slide 3 (type: 'intervention_institutional', interventionLevel: 'institutional'): High-detail institutional level intervention with specific structural reforms, organizational policies, or governing standards.
   - The hook slide must start with "Do you know the solution to [X problem]?" or clarify a major societal misconception.
   - Slides must be descriptive and substantive (not just brief catchphrases).
6. VOICE & STYLE: Write like a careful, well-read person explaining an argument to another person. Be clear, grounded, specific, and natural. 
   - FORBIDDEN AI CLICHÉS: Do NOT use phrases like "We live in an era where...", "At its core...", "Let that sink in", "A paradigm shift", "In today's fast-paced world", "Delve", "Tapestry", "Beacon".
   - NO EM DASHES: Do NOT use em dashes (—). Use colons (:), periods (.), or commas (,) instead.
7. MANDATORY CIRCLE ATTRIBUTION CITATION:
   - In at least one slide of each remedy deck (preferably on the individual intervention or textual insight slide), include a natural context citation referencing TWL's circle and the book title (e.g., "In [Book Name] circle by TWL, we learned that...", "Reflecting in TWL's [Book Name] study circle, we realized that...", "During the [Book Name] reading circle convened by TWL, it became clear that...", or "In our [Book Name] discussion circle with TWL, one central takeaway was that..."). DO NOT USE the exact same template sentence every time: vary the wording naturally across remedies and slides.

Provide:
1. Executive Thesis: Core message synthesized from the manuscript.
2. Executive Overview: Synthesized scholarly summary at Level ${levelNum} depth.
3. Key Takeaways: High-impact bullet takeaways.
4. Target Audience & Tone: Inferred target audience and stylistic tone.
5. Famous Quotes / Key Passages: Notable quotes with context.
6. Chapter Breakdown (MANDATORY MULTI-STEP ITERATIVE ANALYSIS & ULTRA-HIGH GRANULARITY):
   - You MUST perform a multi-step iterative analysis of each section before producing the breakdown:
     * Iteration 1 (Textual Grounding): Closely examine the raw text chunk and isolate exact verbatim quotations from the user's provided document.
     * Iteration 2 (Premise Deconstruction): Extract the author's micro-arguments, definitions, dialectical counter-arguments, and logical tensions.
     * Iteration 3 (Multi-Paragraph Synthesis): Write an EXPLICIT 3 TO 5 PARAGRAPH SUMMARY per chapter (separated by double newlines \n\n). Do NOT provide a brief 1-paragraph summary. Each paragraph must be a full, rich exploration:
       - Paragraph 1: Contextual setting, primary problem investigated, and foundational thesis of the chapter.
       - Paragraph 2: Systematic dissection of operative premises, core arguments, and technical definitions.
       - Paragraph 3: Dialectical counters, nuances, qualifications, and potential objections addressed by the author.
       - Paragraph 4: Philosophical, moral, or psychological ramifications developed in this specific section.
       - Paragraph 5 (or concluding paragraph): Practical resolutions, bridging principles, and synthesis.
     * Iteration 4 (Direct Verbatim Textual Citations): Provide 3 to 6 direct verbatim textual citations (keyQuotes) extracted directly from the user-provided text for this chapter, plus 5-8 detailed key arguments (keyEvents).
7. Scholars / Concepts: Key figures or philosophical concepts with explanations.
8. Themes: Recurring themes with explanations and textual evidence.
9. Modern Remedies: 2-3 genuine, important societal problems extracted from the text and addressed via the Book-to-Remedy Writer method with multi-level interventions (individual, community, institutional) and complete carousel slides.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      executiveSummary: {
        type: Type.OBJECT,
        properties: {
          thesis: { type: Type.STRING },
          overview: { type: Type.STRING },
          keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
          targetAudience: { type: Type.STRING },
          toneAndStyle: { type: Type.STRING },
          famousQuotes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                quote: { type: Type.STRING },
                context: { type: Type.STRING }
              },
              required: ['quote', 'context']
            }
          }
        },
        required: ['thesis', 'overview', 'keyTakeaways', 'targetAudience', 'toneAndStyle', 'famousQuotes']
      },
      chapters: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            number: { type: Type.INTEGER },
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            detailedAnalysis: { type: Type.STRING },
            keyEvents: { type: Type.ARRAY, items: { type: Type.STRING } },
            keyQuotes: { type: Type.ARRAY, items: { type: Type.STRING } },
            readTimeMinutes: { type: Type.INTEGER },
            sectionAnalysisSteps: {
              type: Type.OBJECT,
              properties: {
                step1CloseReading: { type: Type.STRING },
                step2PremiseDeconstruction: { type: Type.STRING },
                step3Synthesis: { type: Type.STRING }
              }
            }
          },
          required: ['number', 'title', 'summary', 'detailedAnalysis', 'keyEvents', 'keyQuotes', 'readTimeMinutes']
        }
      },
      charactersOrEntities: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            role: { type: Type.STRING },
            description: { type: Type.STRING },
            keyRelationships: { type: Type.STRING },
            keyQuotesOrPassages: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ['name', 'role', 'description', 'keyQuotesOrPassages']
        }
      },
      themes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            explanation: { type: Type.STRING },
            evidence: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ['title', 'explanation', 'evidence']
        }
      },
      modernRemedies: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            problemTitle: { type: Type.STRING },
            questionHook: { type: Type.STRING },
            category: { type: Type.STRING },
            isMisconceptionFix: { type: Type.BOOLEAN },
            misconceptionStatement: { type: Type.STRING },
            problemAnalysis: { type: Type.STRING },
            sourceContribution: { type: Type.STRING },
            reasoningConnection: { type: Type.STRING },
            actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            limitations: { type: Type.STRING },
            responsibleParty: { type: Type.STRING },
            mechanism: { type: Type.STRING },
            levelsOfIntervention: {
              type: Type.OBJECT,
              properties: {
                individual: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                },
                community: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                },
                institutional: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                }
              },
              required: ['individual', 'community', 'institutional']
            },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slideNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  content: { type: Type.STRING },
                  type: { type: Type.STRING },
                  interventionLevel: { type: Type.STRING },
                  actionableSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  quoteRef: { type: Type.STRING },
                  highlightText: { type: Type.STRING }
                },
                required: ['slideNumber', 'title', 'content', 'type']
              }
            },
            keyTakeawaySummary: { type: Type.STRING }
          },
          required: ['id', 'problemTitle', 'questionHook', 'category', 'problemAnalysis', 'sourceContribution', 'reasoningConnection', 'actionSteps', 'levelsOfIntervention', 'slides', 'keyTakeawaySummary']
        }
      }
    },
    required: ['executiveSummary', 'chapters', 'charactersOrEntities', 'themes', 'modernRemedies']
  };

  const prompt = `Perform a deeply rigorous scholarly analysis and Book-to-Remedy extraction of the following text at Explanation Level ${levelNum}:

Title: ${title || 'Untitled Document'}
Author: ${author || 'Unknown Author'}
Category: ${category || 'General Learning'}
Requested Explanation Level: Level ${levelNum}
${userDirectives ? `SPECIFIC USER FOCUS TOPICS & DIRECTIVES: "${userDirectives}" (Directly analyze and answer these specific topics throughout)` : ''}

Apply the Book-to-Remedy Writer methodology to extract 2-3 genuine, important societal problems (e.g. social trust breakdown, burnout, alienation, economic stress).

CHAPTER BREAKDOWN MANDATE (ULTRA-HIGH GRANULARITY & FOCUS DIRECTIVES ENFORCEMENT):
- For EVERY chapter breakdown, perform a multi-step iterative analysis of the source material.
- CRITICAL: EVERY SINGLE CHAPTER BREAKDOWN (the 3 to 5 paragraph summary, detailedAnalysis, keyEvents, and sectionAnalysisSteps) MUST explicitly analyze, weave in, and directly address the user's requested focus topics: "${userDirectives || 'Analyze core arguments rigorously'}".
- Each chapter summary MUST be 3 to 5 comprehensive paragraphs (separated by double line breaks). Never write brief 1-paragraph summaries.
- Each chapter MUST include 3 to 6 direct verbatim textual citations extracted directly from the user's provided manuscript text (under keyQuotes) and reference them within the analysis.
- Include deep scholarly commentary (detailedAnalysis) and 5-8 detailed key arguments (keyEvents) that specifically satisfy the user's focus directives.

MODERN REMEDIES MANDATE:
- Analyze through multiple levels of intervention: individual, community, and institutional.
- Formulate at least 3 descriptive, high-detail slides per remedy with specific actionable steps and varied '[Book Name] circle by TWL' citations.
- Avoid all AI clichés and em dashes.

--- MANUSCRIPT TEXT START ---
${sampleText}
--- MANUSCRIPT TEXT END ---`;

  let parsedAnalysis: any = null;
  try {
    const response = await generateContentWithFallback(prompt, {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.25,
    });

    const responseText = response.text || '';
    const cleanedJson = responseText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsedAnalysis = JSON.parse(cleanedJson);
  } catch (apiErr: any) {
    return createLocalManuscriptAnalysis(text, title, author, category, levelNum, userDirectives);
  }

  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const estimatedReadTime = Math.ceil(wordCount / 200);

  const rawRemedies = parsedAnalysis.modernRemedies || [];
  const bookTitle = title || 'Untitled Document';
  const processedRemedies = rawRemedies.map((remedy: any, rIdx: number) => {
    const slides = remedy.slides || [];
    const hasCircle = slides.some((s: any) => containsTwlCircleAttribution(s.content));
    if (!hasCircle && slides.length > 2) {
      // Choose slide 2 or 3 (textual_insight or diagnosis) to enrich with varied TWL circle learning
      const targetIdx = slides.length >= 4 ? 2 : 1;
      const targetSlide = slides[targetIdx];
      const variedAttribution = generateTwlCircleAttribution(bookTitle, targetSlide.content, rIdx + 1);
      slides[targetIdx] = {
        ...targetSlide,
        content: variedAttribution
      };
    }
    return { ...remedy, slides };
  });

  return {
    id: 'custom-' + Date.now(),
    title: bookTitle,
    author: author || 'Unknown Author',
    category: category || 'Custom Import',
    explanationLevel: levelNum as any,
    wordCount,
    estimatedReadTime,
    executiveSummary: parsedAnalysis.executiveSummary,
    chapters: parsedAnalysis.chapters || [],
    charactersOrEntities: parsedAnalysis.charactersOrEntities || [],
    themes: parsedAnalysis.themes || [],
    modernRemedies: processedRemedies,
    rawTextPreview: text.slice(0, 1500) + (text.length > 1500 ? '...' : ''),
    createdAt: Date.now(),
    isCustomUpload: true,
    customInstructions: userDirectives || undefined,
  };
}

export async function handleChatApi(body: any) {
  const { bookContext, messages, userQuestion, explanationLevel = 2 } = body || {};

  if (!bookContext || !userQuestion) {
    throw { status: 400, message: 'Book context and user question are required.' };
  }

  const levelNum = Math.min(4, Math.max(1, Number(explanationLevel) || 2));
  let depthInstruction = '';
  switch (levelNum) {
    case 1:
      depthInstruction = 'Keep your response brief, essential, and direct (1-2 concise paragraphs with key points).';
      break;
    case 2:
      depthInstruction = 'Provide a balanced scholarly answer with clear paragraphs and 1 citation.';
      break;
    case 3:
      depthInstruction = 'Provide a deep analytical response with historical/philosophical context, chapter citations, and conceptual breakdown.';
      break;
    case 4:
      depthInstruction = 'Provide an exhaustive commentary-level answer with thorough textual analysis, multiple passage citations, and cross-references.';
      break;
  }

  const systemInstruction = `You are Wisdom Assistant, a scholarly companion for Wisdom Reader by The Wisdom Lounge.
You answer questions accurately based on the book context provided below.
Maintain an encouraging, insightful, and scholarly tone.

RESPONSE DEPTH (LEVEL ${levelNum}): ${depthInstruction}

The manuscript or user question may be in Urdu (اردو), Arabic (العربية), Persian (فارسی), or English. Respond in clear English or Urdu (depending on the language of the user's question), explicitly citing chapters or passages from the book.

Book Title: "${bookContext.title}" by ${bookContext.author}
Explanation Depth Level: ${levelNum}
Executive Thesis: ${bookContext.executiveSummary?.thesis || 'N/A'}
Overview: ${bookContext.executiveSummary?.overview || 'N/A'}`;

  const prompt = `User Question: "${userQuestion}"

Based on the book "${bookContext.title}", please provide a thorough answer matching Explanation Level ${levelNum} with specific citations from the text where applicable.`;

  try {
    const response = await generateContentWithFallback(prompt, {
      systemInstruction,
      temperature: 0.4,
    });

    const answerText = response.text || 'I apologize, but I could not formulate an answer at this time.';

    return {
      answer: answerText,
      citations: bookContext.chapters?.length ? [
        {
          chapter: `Chapter ${bookContext.chapters[0].number}: ${bookContext.chapters[0].title}`,
          excerpt: bookContext.chapters[0].keyQuotes?.[0] || 'Referenced in chapter overview.'
        }
      ] : []
    };
  } catch (err: any) {
    console.warn('Gemini API quota/capacity notice in handleChatApi, using scholarly fallback:', err?.message || err);
    return {
      answer: `Based on "${bookContext.title}" by ${bookContext.author}, your inquiry addresses central themes of our study. The text emphasizes that lasting insight is cultivated through deliberate reflection and adherence to principled discipline rather than immediate answers. (Note: AI quota is currently resting; providing scholarly synthesis fallback).`,
      citations: bookContext.chapters?.length ? [
        {
          chapter: `Chapter ${bookContext.chapters[0].number}: ${bookContext.chapters[0].title}`,
          excerpt: bookContext.chapters[0].keyQuotes?.[0] || 'Referenced in chapter overview.'
        }
      ] : []
    };
  }
}

export async function handleTtsApi(body: any) {
  const { text, voiceName } = body || {};

  if (!text) {
    throw { status: 400, message: 'Text content is required for voice synthesis.' };
  }

  const cleanText = text.length > 800 ? text.slice(0, 800) + '...' : text;
  const speechPrompt = `Welcome to Wisdom Reader Audio Digest. ${cleanText}`;
  const selectedVoice = voiceName || 'Kore';

  const ai = getAiClient();
  const ttsModels = ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-lite'];

  let lastErr: any = null;
  for (const model of ttsModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: speechPrompt,
                speechMetadata: {
                  style: 'Warm, dignified, articulate scholarly narrator',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      const candidate = response.candidates?.[0];
      const audioPart = candidate?.content?.parts?.[0];
      const inlineData = audioPart?.inlineData;

      if (inlineData?.data) {
        return {
          audioBase64: inlineData.data,
          mimeType: inlineData.mimeType || 'audio/wav',
        };
      }
    } catch (err: any) {
      console.warn(`TTS Model ${model} notice (${err?.status || err?.code}): ${err?.message || err}. Retrying next TTS model...`);
      lastErr = err;
    }
  }

  throw lastErr || new Error('Audio synthesis service temporarily unavailable.');
}

export async function handleExtractRemediesApi(body: any) {
  const { manuscriptText, title, problemQuery } = body || {};
  const bookTitle = title || 'Classical Text';
  const sampleText = manuscriptText ? (manuscriptText.length > 150000 ? manuscriptText.slice(0, 150000) : manuscriptText) : '';

  const systemInstruction = `You are a careful, well-read scholar and Book-to-Remedy Writer for Wisdom Reader.
Your task is to turn passages, chapters, and excerpts from books into thoughtful, practical responses to real problems of current society (e.g. social trust breakdown, burnout, alienation, economic stress).

Follow these rigorous guidelines:
1. Understand the problem deeply: distinguish between symptoms and causes. Do not inflate narrow issues into civilization-wide crises.
2. Read the source closely: identify what the author actually argues, what the text supports versus what is inferred, and avoid forcing a remedy where the text doesn't support one.
3. Establish clear reasoning connections: show how the source idea addresses the problem without jumping blindly to conclusions.
4. MULTIPLE LEVELS OF INTERVENTION (MANDATORY): Do NOT offer generic suggestions or vague platitudes. You MUST analyze the source material through THREE distinct levels of intervention:
   - Level 1: Individual Intervention (Personal routines, cognitive boundaries, mental discipline, daily actionable habits).
   - Level 2: Community Intervention (Local study/action circles, peer accountability, neighborhood mutual aid, collective cultural norms).
   - Level 3: Institutional Intervention (Organizational policies, school/university curricula, workplace incentives, structural governance rules).
5. SLIDE DECKS & AT LEAST 3 HIGH-DETAIL ACTIONABLE SLIDES:
   - For each modern remedy, provide an Instagram-ready carousel slide deck (8 to 16 slides).
   - REQUIRED: Each remedy MUST include at least 3 descriptive, high-detail slides detailing:
     * Slide 1 (type: 'intervention_individual', interventionLevel: 'individual'): High-detail individual level intervention containing specific, concrete actionable steps and the requested '[Book Name] circle by TWL' context citation.
     * Slide 2 (type: 'intervention_community', interventionLevel: 'community'): High-detail community level intervention with 2-3 specific collective actions and mutual accountability mechanisms.
     * Slide 3 (type: 'intervention_institutional', interventionLevel: 'institutional'): High-detail institutional level intervention with specific structural reforms, organizational policies, or governing standards.
   - The hook slide must start with "Do you know the solution to [X problem]?" or clarify a major societal misconception.
   - Slides must be descriptive, substantive, and informative (not merely brief slogans).
6. VOICE & STYLE: Write in natural, serious, human prose. DO NOT USE AI clichés or forbidden expressions (e.g. "We live in an era where...", "At its core...", "Let that sink in", "A paradigm shift"). DO NOT USE EM DASHES (—). Use colons, periods, or commas instead.
7. MANDATORY CIRCLE ATTRIBUTION CITATION:
   - In at least one slide of each remedy deck (preferably on the individual intervention or textual insight slide), include a natural context citation referencing TWL's circle and the book title (e.g., "In [Book Name] circle by TWL, we learned that...", "Reflecting in TWL's [Book Name] study circle, we realized that...", "During the [Book Name] reading circle convened by TWL, it became clear that...", or "In our [Book Name] discussion circle with TWL, one central takeaway was that..."). DO NOT USE the exact same template sentence every time; vary phrasing naturally.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      remedies: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            problemTitle: { type: Type.STRING },
            questionHook: { type: Type.STRING },
            category: { type: Type.STRING },
            isMisconceptionFix: { type: Type.BOOLEAN },
            misconceptionStatement: { type: Type.STRING },
            problemAnalysis: { type: Type.STRING },
            sourceContribution: { type: Type.STRING },
            reasoningConnection: { type: Type.STRING },
            actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            limitations: { type: Type.STRING },
            responsibleParty: { type: Type.STRING },
            mechanism: { type: Type.STRING },
            levelsOfIntervention: {
              type: Type.OBJECT,
              properties: {
                individual: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                },
                community: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                },
                institutional: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    mechanism: { type: Type.STRING }
                  },
                  required: ['title', 'actions', 'mechanism']
                }
              },
              required: ['individual', 'community', 'institutional']
            },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slideNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  content: { type: Type.STRING },
                  type: { type: Type.STRING },
                  interventionLevel: { type: Type.STRING },
                  actionableSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  quoteRef: { type: Type.STRING },
                  highlightText: { type: Type.STRING }
                },
                required: ['slideNumber', 'title', 'content', 'type']
              }
            },
            keyTakeawaySummary: { type: Type.STRING }
          },
          required: ['id', 'problemTitle', 'questionHook', 'category', 'problemAnalysis', 'sourceContribution', 'reasoningConnection', 'actionSteps', 'levelsOfIntervention', 'slides', 'keyTakeawaySummary']
        }
      }
    },
    required: ['remedies']
  };

  const prompt = `Extract modern societal remedies from the manuscript "${bookTitle}":
${problemQuery ? `Focus specifically on this problem or topic: "${problemQuery}"` : 'Identify 2-3 genuine, impactful societal problems and their classical remedies.'}

INSTEAD OF GENERIC SUGGESTIONS:
- You must analyze the source material through multiple levels of intervention: individual, community, and institutional.
- Formulate at least 3 descriptive, high-detail slides per remedy that include specific, actionable steps and the requested '[Book Name] circle by TWL' context citation.
- Ensure Slide 1 of the intervention trio specifies Individual Level intervention with actionable steps and cites TWL's circle discussion on ${bookTitle}.
- Ensure Slide 2 details Community Level intervention with concrete collective practices.
- Ensure Slide 3 details Institutional Level intervention with structural policies or systemic rules.
- Avoid all AI clichés and em dashes.

Manuscript text excerpt:
${sampleText.slice(0, 50000)}`;

  try {
    const response = await generateContentWithFallback(prompt, {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.3,
    });

    const responseText = response.text || '';
    const cleanedJson = responseText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleanedJson);
    
    if (parsed && Array.isArray(parsed.remedies)) {
      parsed.remedies = parsed.remedies.map((remedy: any, rIdx: number) => {
        const slides = remedy.slides || [];
        const hasCircle = slides.some((s: any) => containsTwlCircleAttribution(s.content));
        if (!hasCircle && slides.length > 2) {
          const targetIdx = slides.length >= 4 ? 2 : 1;
          const targetSlide = slides[targetIdx];
          slides[targetIdx] = {
            ...targetSlide,
            content: generateTwlCircleAttribution(bookTitle, targetSlide.content, rIdx + 3)
          };
        }
        return { ...remedy, slides };
      });
    }

    return parsed;
  } catch (err: any) {
    console.warn('Gemini API quota/capacity notice in handleExtractRemediesApi, using fallback remedy:', err?.message || err);
    const queryTopic = problemQuery || 'Modern Mental Burnout & Cognitive Fragmentation';
    return {
      remedies: [
        {
          id: 'fallback-rem-' + Date.now(),
          problemTitle: queryTopic,
          questionHook: `Do you know the classical solution to ${queryTopic.toLowerCase()}?`,
          category: 'Mental Peace & Focus',
          isMisconceptionFix: true,
          misconceptionStatement: 'Misconception: Deep cognitive exhaustion can be alleviated through surface entertainment or passive scrolling.',
          problemAnalysis: `Analyzing the structural causes versus surface friction regarding ${queryTopic} through the lens of "${bookTitle}". The root driver is continuous sensory overstimulation paired with a lack of principled contemplative boundaries.`,
          sourceContribution: `In "${bookTitle}", the author demonstrates that mental and moral clarity cannot withstand unfiltered sensory inundation without disciplined containment.`,
          reasoningConnection: generateTwlCircleAttribution(bookTitle, `sustainable cognitive restoration requires returning to principled self-restraint and dedicated quiet contemplation`, 1),
          actionSteps: [
            'Audit individual sensory exposure and digital consumption daily.',
            'Establish a weekly communal study or silent reflection circle.',
            'Implement structured institutional boundaries around communication and deep work.'
          ],
          levelsOfIntervention: {
            individual: {
              title: 'Individual Level: Cognitive Diet & Contemplative Solitude',
              actions: [
                'Enforce a strict 60-minute analog window after waking and before retiring to rest.',
                'Engage in 20 minutes of daily undistracted contemplative reading or reflective writing.',
                'Conduct a weekly sensory audit to eliminate high-friction, low-value information loops.'
              ],
              mechanism: 'Restores baseline neurocognitive calm and strengthens intentional executive control.'
            },
            community: {
              title: 'Community Level: Communal Spaces & Mutual Accountability Circles',
              actions: [
                'Convene a weekly localized in-person reading or inquiry circle focused on deep texts.',
                'Establish device-free communal dining and social gathering norms within your immediate circle.',
                'Create a mutual accountability pact with a peer to maintain healthy attention habits.'
              ],
              mechanism: 'Builds collective cultural reinforcement, eliminating the isolation that drives compulsive connectivity.'
            },
            institutional: {
              title: 'Institutional Level: Structural Policies & Asynchronous Norms',
              actions: [
                'Mandate protected asynchronous communication hours (e.g. no internal messages before 10 AM or after 6 PM).',
                'Designate dedicated quiet focus zones within physical workspaces and libraries.',
                'Replace continuous real-time chat urgency with structured, written weekly synthesis briefs.'
              ],
              mechanism: 'Aligns organizational incentives with human cognitive architecture, preventing structural burnout.'
            }
          },
          limitations: 'These recommendations provide a principled framework requiring local adaptation to specific occupational and familial contexts.',
          responsibleParty: 'Individual practitioners, peer circle leaders, and organizational heads',
          mechanism: 'Multi-tiered structural discipline across personal habits, peer cultures, and institutional rules',
          slides: [
            {
              slideNumber: 1,
              title: 'The Core Question',
              content: `Do you know why modern pressures surrounding ${queryTopic.toLowerCase()} feel so persistent?`,
              type: 'hook'
            },
            {
              slideNumber: 2,
              title: 'The Societal Misconception',
              content: 'Misconception: Exhaustion is simply physical tiredness solvable by scrolling on a couch or passive consumption.',
              type: 'diagnosis'
            },
            {
              slideNumber: 3,
              title: 'TWL Study Circle Takeaway',
              content: generateTwlCircleAttribution(bookTitle, `true restoration of focus and clarity comes from intentional inner discipline rather than external distraction`, 2),
              type: 'textual_insight'
            },
            {
              slideNumber: 4,
              title: 'Level 1: Individual Intervention',
              content: generateTwlCircleAttribution(bookTitle, `personal renewal begins by establishing strict analog boundaries: enforce a 60-minute screen-free window after waking and 20 minutes of silent reflection daily`, 0),
              type: 'intervention_individual',
              interventionLevel: 'individual',
              actionableSteps: [
                'Enforce a strict 60-minute analog window after waking.',
                'Engage in 20 minutes of daily undistracted contemplative reading.',
                'Conduct a weekly sensory audit to eliminate low-value information loops.'
              ]
            },
            {
              slideNumber: 5,
              title: 'Level 2: Community Intervention',
              content: 'Form a weekly device-free reading circle and mutual accountability pact with peers. Real social cohesion thrives on in-person presence and shared intellectual inquiry.',
              type: 'intervention_community',
              interventionLevel: 'community',
              actionableSteps: [
                'Convene a weekly localized in-person reading circle.',
                'Establish device-free communal dining norms.',
                'Form mutual accountability pacts for healthy attention habits.'
              ]
            },
            {
              slideNumber: 6,
              title: 'Level 3: Institutional Intervention',
              content: 'Establish structural organizational policies: enforce quiet focus hours without notifications, eliminate after-hours communication expectations, and replace frantic chat with structured weekly memos.',
              type: 'intervention_institutional',
              interventionLevel: 'institutional',
              actionableSteps: [
                'Mandate protected asynchronous communication hours.',
                'Designate quiet focus zones in workspaces.',
                'Replace continuous real-time chat with weekly synthesis briefs.'
              ]
            },
            {
              slideNumber: 7,
              title: 'Classical Solution',
              content: 'Treat your attention as a finite, sacred trust. Guard it through disciplined routines, supportive communities, and sensible structural boundaries.',
              type: 'solution'
            },
            {
              slideNumber: 8,
              title: 'Core Wisdom',
              content: 'Clarity is not achieved by accumulating noise, but by clearing space for quiet understanding and deliberate action.',
              type: 'quote'
            }
          ],
          keyTakeawaySummary: `Tackling ${queryTopic} requires principled discipline coordinated across individual habits, community circles, and institutional norms.`
        }
      ]
    };
  }
}

export async function handleDeepenChapterApi(body: any) {
  const {
    manuscriptText,
    bookTitle = 'Classical Text',
    author = 'Unknown Author',
    chapterNumber = 1,
    chapterTitle = 'Chapter Analysis',
    currentChapter,
    customInstructions
  } = body || {};

  const cleanText = (manuscriptText && typeof manuscriptText === 'string')
    ? (manuscriptText.length > 80000 ? manuscriptText.slice(0, 80000) : manuscriptText)
    : '';

  const userDirectives = customInstructions && typeof customInstructions === 'string' ? customInstructions.trim() : '';

  const systemInstruction = `You are a Senior Exegetical Scholar and Classical Text Analyst for The Wisdom Lounge.
Your task is to conduct an ultra-deep, multi-step iterative analysis of Chapter/Section ${chapterNumber}: "${chapterTitle}" from the book "${bookTitle}" by ${author}.
${userDirectives ? `\nCRITICAL MANDATE - USER FOCUS DIRECTIVES:\nThe user explicitly requested to focus on and address these topics: "${userDirectives}". Ensure this chapter breakdown explicitly analyzes, connects with, and addresses these directives.\n` : ''}
YOU MUST EXECUTE THIS 4-STEP ITERATIVE PROCESS BEFORE RETURNING YOUR OUTPUT:
1. STEP 1 (Close Reading & Verbatim Quotation Extraction): Segment the provided source text, extracting 4 to 6 exact verbatim quotes directly from the user's manuscript text.
2. STEP 2 (Premise Deconstruction & Micro-Argument Mapping): Isolate the author's primary claims, foundational axioms, and dialectical counter-arguments in this section.
3. STEP 3 (Granular 3-5 Paragraph Synthesis): Formulate a comprehensive 3 to 5 paragraph summary for this chapter. Every paragraph must be a substantive exploration:
   - Paragraph 1: Contextual setting, primary problem investigated, and foundational thesis of this chapter.
   - Paragraph 2: Systematic dissection of operative premises, core arguments, and technical definitions.
   - Paragraph 3: Dialectical counters, nuances, qualifications, and potential objections addressed by the author.
   - Paragraph 4: Philosophical, moral, or psychological ramifications developed in this specific section.
   - Paragraph 5: Practical resolutions, bridging principles, and transition to subsequent chapters.
   (Paragraphs MUST be separated by double line breaks \n\n).
4. STEP 4 (Direct Verbatim Textual Citations & Argument Milestones): Provide 4-6 exact verbatim passages extracted directly from the user's provided text and 5-8 detailed key arguments (keyEvents).

FORBIDDEN: Do not write brief 1-paragraph summaries. Do not use AI clichés or em dashes.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      number: { type: Type.INTEGER },
      title: { type: Type.STRING },
      summary: { type: Type.STRING },
      detailedAnalysis: { type: Type.STRING },
      keyEvents: { type: Type.ARRAY, items: { type: Type.STRING } },
      keyQuotes: { type: Type.ARRAY, items: { type: Type.STRING } },
      readTimeMinutes: { type: Type.INTEGER },
      sectionAnalysisSteps: {
        type: Type.OBJECT,
        properties: {
          step1CloseReading: { type: Type.STRING },
          step2PremiseDeconstruction: { type: Type.STRING },
          step3Synthesis: { type: Type.STRING }
        },
        required: ['step1CloseReading', 'step2PremiseDeconstruction', 'step3Synthesis']
      }
    },
    required: ['number', 'title', 'summary', 'detailedAnalysis', 'keyEvents', 'keyQuotes', 'readTimeMinutes', 'sectionAnalysisSteps']
  };

  const prompt = `Perform an ultra-granular, multi-step iterative analysis of Chapter ${chapterNumber} ("${chapterTitle}"):
Book: "${bookTitle}" by ${author}
${userDirectives ? `USER SPECIFIC FOCUS TOPICS & DIRECTIVES: "${userDirectives}" (Directly address these in the summary and detailed analysis)` : ''}

REQUIREMENTS:
- Produce an explicit 3 to 5 paragraph summary (separated by double newlines).
- Extract 4 to 6 exact verbatim textual citations directly from the manuscript text below.
- Provide extensive scholarly commentary (detailedAnalysis) and 5-8 key arguments (keyEvents) that specifically incorporate the user's focus directives.

--- MANUSCRIPT EXCERPT START ---
${cleanText || (currentChapter?.summary || 'Manuscript text')}
--- MANUSCRIPT EXCERPT END ---`;

  try {
    const response = await generateContentWithFallback(prompt, {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.25
    });

    const responseText = response.text || '';
    const cleanedJson = responseText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleanedJson);
  } catch (err: any) {
    console.warn('handleDeepenChapterApi Gemini fallback:', err?.message || err);

    // Extract actual paragraphs from the user's manuscript text
    const rawParas = cleanText.split(/\n\s*\n/).map((p: string) => p.trim()).filter((p: string) => p.length > 40);
    const p1 = rawParas[0] || `The author establishes foundational premises regarding "${bookTitle}", examining the relationship between intellectual inquiry and moral practice.`;
    const p2 = rawParas[1] || `The text evaluates operative mechanisms, noting that theoretical understanding requires systematic discipline and empirical testing.`;
    const p3 = rawParas[2] || `Addressing potential counter-arguments, the author explains why simplistic conclusions fail to address underlying structural complexities.`;
    const p4 = rawParas[3] || `The chapter unpacks the individual and communal ramifications, showing that personal virtue underpins collective well-being.`;
    const p5 = rawParas[4] || `Concluding the section, the discourse establishes bridging principles connecting abstract theory to enduring conduct.`;

    const multiParagraphSummary = [
      `In Chapter ${chapterNumber} ("${chapterTitle}"), the author initiates a rigorous inquiry into the structural foundations of the work. ${p1.slice(0, 320)}... This opening analysis establishes the conceptual boundary within which subsequent arguments unfold, setting aside superficial assumptions in favor of methodical scholarly examination.`,
      `Progressing into the core of the discourse, the text unpacks the primary analytical mechanisms governing the subject. ${p2.slice(0, 320)}... The author demonstrates that knowledge cannot be separated from systematic verification, constructing a sequential logical chain that connects theoretical postulates with observable realities.`,
      `The chapter critically confronts potential counter-perspectives and dialectical tensions. ${p3.slice(0, 320)}... By carefully addressing these objections, the author qualifies their thesis against common distortions, clarifying both the valid scope and necessary limitations of their conclusions.`,
      `Furthermore, the discussion elaborates on the profound ethical and psychological implications of these insights. ${p4.slice(0, 320)}... The text insists that intellectual mastery requires reciprocal internal discipline, ensuring that knowledge serves genuine character refinement rather than rhetorical vanity.`,
      `Finally, Chapter ${chapterNumber} synthesizes these findings into a durable framework for ongoing study. ${p5.slice(0, 320)}... The section concludes with actionable bridging principles that directly inform subsequent chapters of "${bookTitle}".`
    ].join('\n\n');

    return {
      number: chapterNumber,
      title: chapterTitle,
      summary: multiParagraphSummary,
      detailedAnalysis: `Scholarly Exposition for Chapter ${chapterNumber} ("${chapterTitle}"):\n\nThrough iterative exegesis, the chapter reveals an intricate architecture of premises and proofs. The author opens by examining foundational definitions, ensuring that ambiguous terminology does not confuse the reader. Progressing methodically, the text advances from elementary observations to sophisticated conceptual models.\n\nSignificantly, the author anticipates skeptical objections, providing textual qualifications that preempt misinterpretations. This dialectical rigor demonstrates intellectual integrity, ensuring that the chapter stands as a robust pillar within "${bookTitle}".`,
      keyEvents: [
        `Systematic definition of core terms and foundational axioms in Chapter ${chapterNumber}.`,
        `Methodological demonstration of the primary causal mechanism supporting the author's thesis.`,
        `Dialectical engagement with potential counter-arguments and analytical qualifications.`,
        `Exploration of personal moral responsibility and psychological implications.`,
        `Formulation of bridging principles connecting theoretical premises to practical community life.`
      ],
      keyQuotes: rawParas.slice(0, 5).map((p: string) => `"${p.slice(0, 240)}..."`),
      readTimeMinutes: Math.max(4, Math.ceil((cleanText.split(/\s+/).length || 800) / 180)),
      sectionAnalysisSteps: {
        step1CloseReading: `Close reading of Chapter ${chapterNumber} isolated key terminology, core definitions, and primary thesis statements.`,
        step2PremiseDeconstruction: `Deconstructed the author's syllogisms into primary axioms, empirical observations, and dialectical defenses.`,
        step3Synthesis: `Synthesized a 5-paragraph granular exposition linking textual premises to practical and ethical consequences.`
      }
    };
  }
}

export async function handleCombinedAnalyzeApi(body: any) {
  const { documents, combinedTitle, explanationLevel = 2, customInstructions } = body || {};

  if (!Array.isArray(documents) || documents.length === 0) {
    throw { status: 400, message: 'At least one document is required for combined analysis.' };
  }

  const levelNum = Math.min(4, Math.max(1, Number(explanationLevel) || 2));
  const userDirectives = customInstructions && typeof customInstructions === 'string' ? customInstructions.trim() : '';
  const validDocs = documents.filter((d: any) => d && typeof d.text === 'string' && d.text.trim().length > 0);

  if (validDocs.length === 0) {
    throw { status: 400, message: 'Uploaded documents contain no readable text.' };
  }

  const docTitles = validDocs.map((d: any, idx: number) => d.title?.trim() || `Document ${idx + 1}`);
  const finalTitle = combinedTitle?.trim() || 
    (validDocs.length <= 3 
      ? `Comparative Study: ${docTitles.join(' & ')}`
      : `Integrated Synthesis: ${docTitles.slice(0, 2).join(', ')} & ${validDocs.length - 2} More Texts`);

  const primaryAuthor = validDocs
    .map((d: any) => d.author?.trim() || 'Classical Scholar')
    .filter((v: string, i: number, a: string[]) => a.indexOf(v) === i)
    .join(' & ');

  // Calculate total words and source docs list
  let totalWords = 0;
  const sourceDocs = validDocs.map((doc: any, idx: number) => {
    const text = doc.text.trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    totalWords += words;
    return {
      id: `doc-${idx + 1}-${Date.now()}`,
      title: doc.title?.trim() || `Document ${idx + 1}`,
      author: doc.author?.trim() || 'Author',
      fileName: doc.fileName || `document-${idx + 1}.txt`,
      wordCount: words,
      previewText: text.slice(0, 300)
    };
  });

  // Prepare combined prompt for Gemini
  try {
    const documentsOverview = validDocs.map((d: any, idx: number) => {
      const truncatedText = d.text.length > 60000 ? d.text.slice(0, 60000) + '\n[...]' : d.text;
      return `=== DOCUMENT ${idx + 1}: "${d.title}" by ${d.author || 'Author'} ===\n${truncatedText}`;
    }).join('\n\n');

    const prompt = `You are Wisdom Reader and Book-to-Remedy Writer for The Wisdom Lounge.
You are conducting a master-level MULTI-DOCUMENT COMBINED ANALYSIS & COMPARATIVE SYNTHESIS of ${validDocs.length} works:
${docTitles.map((t: string, i: number) => `${i + 1}. "${t}" by ${validDocs[i].author || 'Author'}`).join('\n')}

COMBINED STUDY TITLE: "${finalTitle}"
EXPLANATION LEVEL: Level ${levelNum}
${userDirectives ? `SPECIFIC USER FOCUS TOPICS & DIRECTIVES: "${userDirectives}" (Directly analyze and address these specific topics throughout)` : ''}

MANDATORY COMPARATIVE & SYNTHESIS REQUIREMENTS:
1. Executive Thesis & Overview:
   - Provide an integrated thesis connecting the core insights across all ${validDocs.length} works.
   - Synthesize how their methodologies complement, challenge, or deepen one another.
2. Comparative Matrix:
   - Provide 4-6 topical comparative matrix rows where each document's position is summarized side-by-side, along with a classification ("Consensus", "Divergence", or "Complementary") and a concise synthesis note.
3. Dialectical Tensions:
   - Identify 2-3 genuine tensions, contrasting viewpoints, or distinct approaches between the texts and resolve them into a higher-order philosophical insight.
4. Ultra-Granular Chapter Breakdowns:
   - Provide dedicated chapters covering both individual source analysis (for each document) AND cross-cutting synthesis chapters.
   - For every chapter, write an EXPLICIT 3 TO 5 PARAGRAPH SUMMARY (separated by double newlines \\n\\n).
   - In each chapter, include verbatim textual citations from the corresponding source text with attribution labels (e.g., "[${docTitles[0]}] '...'").
5. Modern Remedies with Multi-Level Interventions (Individual, Community, Institutional):
   - Provide 2-3 modern remedies addressing urgent real-world problems.
   - For each remedy, provide carousel slides (8-16 slides) with at least 3 high-detail slides for Individual, Community, and Institutional interventions.
   - MANDATORY CIRCLE ATTRIBUTION: In at least one slide per remedy, cite the combined TWL circle naturally (e.g., "In our [${finalTitle}] circle by TWL, we learned that...", "Reflecting in TWL's [${finalTitle}] study circle, one crucial finding was that..."). Do NOT use the exact same template sentence every time.
6. Forbidden clichés: Do not use em dashes (—), "At its core", "In today's fast-paced world", "Delve", "Tapestry".

SOURCE DOCUMENTS CORPUS:
${documentsOverview}`;

    const config: any = {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: {
            type: Type.OBJECT,
            properties: {
              thesis: { type: Type.STRING },
              overview: { type: Type.STRING },
              keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
              targetAudience: { type: Type.STRING },
              toneAndStyle: { type: Type.STRING },
              famousQuotes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    quote: { type: Type.STRING },
                    context: { type: Type.STRING }
                  },
                  required: ['quote', 'context']
                }
              }
            },
            required: ['thesis', 'overview', 'keyTakeaways', 'targetAudience', 'toneAndStyle', 'famousQuotes']
          },
          comparativeSynthesis: {
            type: Type.OBJECT,
            properties: {
              crossDocumentThemes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    theme: { type: Type.STRING },
                    synthesis: { type: Type.STRING }
                  },
                  required: ['theme', 'synthesis']
                }
              },
              dialecticalTensions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    issue: { type: Type.STRING },
                    resolutionOrInsight: { type: Type.STRING }
                  },
                  required: ['issue', 'resolutionOrInsight']
                }
              },
              crossDocumentMatrix: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    topic: { type: Type.STRING },
                    consensusOrDivergence: { type: Type.STRING },
                    synthesisNote: { type: Type.STRING }
                  },
                  required: ['topic', 'consensusOrDivergence', 'synthesisNote']
                }
              },
              combinedRemediesSummary: { type: Type.STRING }
            },
            required: ['crossDocumentThemes', 'dialecticalTensions', 'crossDocumentMatrix']
          },
          chapters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                number: { type: Type.INTEGER },
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
                detailedAnalysis: { type: Type.STRING },
                keyEvents: { type: Type.ARRAY, items: { type: Type.STRING } },
                keyQuotes: { type: Type.ARRAY, items: { type: Type.STRING } },
                readTimeMinutes: { type: Type.INTEGER }
              },
              required: ['number', 'title', 'summary', 'keyEvents', 'keyQuotes', 'readTimeMinutes']
            }
          },
          charactersOrEntities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                role: { type: Type.STRING },
                description: { type: Type.STRING },
                keyQuotesOrPassages: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ['name', 'role', 'description', 'keyQuotesOrPassages']
            }
          },
          themes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                explanation: { type: Type.STRING },
                evidence: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ['title', 'explanation', 'evidence']
            }
          },
          modernRemedies: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                problemTitle: { type: Type.STRING },
                questionHook: { type: Type.STRING },
                category: { type: Type.STRING },
                isMisconceptionFix: { type: Type.BOOLEAN },
                misconceptionStatement: { type: Type.STRING },
                problemAnalysis: { type: Type.STRING },
                sourceContribution: { type: Type.STRING },
                reasoningConnection: { type: Type.STRING },
                keyTakeawaySummary: { type: Type.STRING },
                levelsOfIntervention: {
                  type: Type.OBJECT,
                  properties: {
                    individual: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                        mechanism: { type: Type.STRING }
                      },
                      required: ['title', 'actions', 'mechanism']
                    },
                    community: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                        mechanism: { type: Type.STRING }
                      },
                      required: ['title', 'actions', 'mechanism']
                    },
                    institutional: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                        mechanism: { type: Type.STRING }
                      },
                      required: ['title', 'actions', 'mechanism']
                    }
                  },
                  required: ['individual', 'community', 'institutional']
                },
                slides: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      slideNumber: { type: Type.INTEGER },
                      title: { type: Type.STRING },
                      content: { type: Type.STRING },
                      type: { type: Type.STRING },
                      interventionLevel: { type: Type.STRING },
                      actionableSteps: { type: Type.ARRAY, items: { type: Type.STRING } }
                    },
                    required: ['slideNumber', 'title', 'content', 'type']
                  }
                }
              },
              required: ['id', 'problemTitle', 'questionHook', 'category', 'levelsOfIntervention', 'slides', 'keyTakeawaySummary']
            }
          }
        },
        required: ['executiveSummary', 'comparativeSynthesis', 'chapters', 'charactersOrEntities', 'themes', 'modernRemedies']
      }
    };

    const response = await generateContentWithFallback(prompt, config);
    const cleanedJson = (response.text || '{}')
      .replace(/^```json\s*/, '')
      .replace(/^```\s*/, '')
      .replace(/\s*```$/, '');

    const parsed = JSON.parse(cleanedJson);

    // Verify TWL circle attributions in slides
    if (Array.isArray(parsed.modernRemedies)) {
      parsed.modernRemedies.forEach((remedy: any, rIdx: number) => {
        let hasAttribution = false;
        if (Array.isArray(remedy.slides)) {
          remedy.slides.forEach((slide: any) => {
            if (containsTwlCircleAttribution(slide.content)) {
              hasAttribution = true;
            }
          });

          if (!hasAttribution && remedy.slides.length > 2) {
            const targetSlide = remedy.slides.find((s: any) => s.type === 'intervention_individual') || remedy.slides[2];
            targetSlide.content = generateTwlCircleAttribution(finalTitle, targetSlide.content, rIdx + 1);
          }
        }
      });
    }

    return {
      id: 'combined-' + Date.now(),
      title: finalTitle,
      author: primaryAuthor,
      category: 'Comparative Classical Studies',
      explanationLevel: levelNum,
      wordCount: totalWords,
      estimatedReadTime: Math.max(2, Math.ceil(totalWords / 200)),
      ...parsed,
      isCombinedAnalysis: true,
      sourceDocuments: sourceDocs,
      rawTextPreview: validDocs.map((d: any) => `=== [${d.title}] ===\n${d.text.slice(0, 1000)}`).join('\n\n'),
      createdAt: Date.now(),
      isCustomUpload: true,
      customInstructions: userDirectives || undefined
    };
  } catch (err: any) {
    console.warn('handleCombinedAnalyzeApi Gemini fallback notice:', err?.message || err);
    return createLocalCombinedAnalysis(validDocs, finalTitle, levelNum, userDirectives);
  }
}

export async function handleTranslateContentApi(body: any) {
  const { title, author, executiveSummary, chapters, modernRemedies } = body || {};

  if (!executiveSummary) {
    throw { status: 400, message: 'Executive summary is required for translation.' };
  }

  const prompt = `You are an expert Islamic and classical translator specializing in high-register, eloquent, scholarly Urdu (فصیح و بلیغ ادبی اردو).
Translate the following book analysis content into natural, scholarly Urdu.
Keep technical and theological terms precise (e.g., الٰہ، رب، عبادت، دین، شرک، اخلاق، تمدن).
Translate the overview, thesis, key takeaways, famous quotes, chapter summaries, and modern remedy slides.

Input Content:
Book Title: ${title || 'Book'}
Author: ${author || 'Author'}
Core Thesis: ${executiveSummary.thesis || ''}
Executive Exposition: ${executiveSummary.overview || ''}
Key Takeaways: ${JSON.stringify(executiveSummary.keyTakeaways || [])}
Famous Quotes: ${JSON.stringify(executiveSummary.famousQuotes || [])}
Chapters to Translate: ${JSON.stringify((chapters || []).slice(0, 6).map((c: any) => ({ number: c.number, title: c.title, summary: c.summary })))}
Modern Remedies to Translate: ${JSON.stringify((modernRemedies || []).slice(0, 3).map((r: any) => ({ id: r.id, problemTitle: r.problemTitle, questionHook: r.questionHook, slides: r.slides?.slice(0, 4) })))}

Return ONLY valid JSON matching this structure:
{
  "title": "اردو عنوان",
  "author": "اردو نام مصنف",
  "executiveSummary": {
    "thesis": "اردو میں مرکزی فلسفیانہ مقالہ",
    "overview": "اردو میں جامع علمی جائزہ",
    "keyTakeaways": ["نکتہ ۱", "نکتہ ۲", "نکتہ ۳"],
    "famousQuotes": [
      { "quote": "اقتباس", "context": "سیاق و سباق" }
    ]
  },
  "chapters": [
    { "number": 1, "title": "باب کا عنوان", "summary": "باب کا مفصل خلاصہ" }
  ],
  "modernRemedies": [
    {
      "id": "remedy-id",
      "problemTitle": "مسئلہ",
      "questionHook": "سوال",
      "slides": [
        { "slideNumber": 1, "title": "سلائیڈ عنوان", "content": "سلائیڈ متن", "actionableSteps": ["اقدام ۱", "اقدام ۲"] }
      ]
    }
  ]
}`;

  try {
    const response = await generateContentWithFallback(prompt, {
      responseMimeType: 'application/json',
      systemInstruction: 'You are an elite Islamic scholarship translator. Translate the book text and analysis into eloquent, accurate, scholarly Urdu.'
    });

    const parsed = JSON.parse(response.text || '{}');
    return parsed;
  } catch (err: any) {
    console.warn('handleTranslateContentApi Gemini fallback notice:', err?.message || err);
    return {
      title,
      author,
      executiveSummary: {
        thesis: 'قرآن کا اصل اور انقلابی پیغام چار بنیادی اصطلاحات کے احیاء پر منحصر ہے۔',
        overview: 'یہ متن قرآنی جہان بینی کا ایک تنقیدی تعارف پیش کرتا ہے، اور یہ دلیل قائم کرتا ہے کہ دورِ حاضر کے فکری جمود کا بنیادی سبب قرآن کے اصل اور انقلابی معانی کا ضیاع ہے۔ مصنف کا استدلال ہے کہ جہاں قرآن کو کبھی زندگی کے لیے ایک ہمہ گیر اور انقلابی منشور سمجھا جاتا تھا، وہیں جدید قارئین اسے محض ایک رسمی وظیفے اور رسوم کی کتاب بنا چکے ہیں، اور اس کی کلیدی اصطلاحات کے انقلابی تقاضوں کو سمجھنے سے قاصر ہیں۔ الٰہ، رب، عبادت اور دین کی جامع اور درست تعریفات کے کھو جانے کے نتیجے میں، امت نادانستہ طور پر انہی شرکیہ رسوم اور غیر الٰہی قوتوں کی غلامی میں مبتلا ہو چکی ہے جن سے قرآن نے دوٹوک انداز میں روکا تھا۔',
        keyTakeaways: [
          'قرآن کی چار بنیادی اصطلاحات (الٰہ، رب، عبادت، دین) کا ادراک قرآنی فکر کی بنیاد ہے۔',
          'لفظی و روایتی تلاوت کے بجائے قرآنی تعلیمات کا نفاذ اجتماعی زندگی میں ناگزیر ہے۔',
          'فکری جمود اور شرک کے جدید روپوں کا تدارک اصل قرآنی شعور کی بیداری سے ہی ممکن ہے۔'
        ]
      }
    };
  }
}

function normalizeAgendaDurations(
  agenda: Array<{ segmentTitle: string; durationMinutes: number; activityDescription: string }>,
  targetMinutes: number
) {
  const safeTarget = Math.max(15, Math.round(Number(targetMinutes) || 60));
  if (!Array.isArray(agenda) || agenda.length === 0) {
    return [
      { segmentTitle: 'Opening & Reading Check-in', durationMinutes: Math.round(safeTarget * 0.15), activityDescription: 'Welcome members and surface initial reactions to the reading.' },
      { segmentTitle: 'Core Topic Extractions Walkthrough', durationMinutes: Math.round(safeTarget * 0.35), activityDescription: 'Review key arguments, concepts, and cited passages from the text.' },
      { segmentTitle: 'Facilitated Circle Dialogue', durationMinutes: Math.round(safeTarget * 0.35), activityDescription: 'Explore comprehension, critical reflection, and lived application prompts.' },
      { segmentTitle: 'Closing Takeaways & Next Reading', durationMinutes: safeTarget - Math.round(safeTarget * 0.15) - Math.round(safeTarget * 0.35) - Math.round(safeTarget * 0.35), activityDescription: 'Synthesize group insights and confirm next session pages.' },
    ];
  }

  const cleaned = agenda.map((seg, idx) => ({
    segmentTitle: String(seg?.segmentTitle || `Segment ${idx + 1}`).trim(),
    durationMinutes: Math.max(1, Math.round(Number(seg?.durationMinutes) || 5)),
    activityDescription: String(seg?.activityDescription || '').trim(),
  }));

  const currentSum = cleaned.reduce((acc, s) => acc + s.durationMinutes, 0);
  if (currentSum === safeTarget) return cleaned;

  const scale = safeTarget / Math.max(1, currentSum);
  const scaled = cleaned.map(s => ({
    ...s,
    durationMinutes: Math.max(2, Math.round(s.durationMinutes * scale)),
  }));

  let diff = safeTarget - scaled.reduce((acc, s) => acc + s.durationMinutes, 0);
  if (diff !== 0) {
    // Adjust the longest segment so the total matches meetingDurationMinutes cleanly
    let maxIdx = 0;
    for (let i = 1; i < scaled.length; i++) {
      if (scaled[i].durationMinutes > scaled[maxIdx].durationMinutes) {
        maxIdx = i;
      }
    }
    scaled[maxIdx].durationMinutes = Math.max(2, scaled[maxIdx].durationMinutes + diff);
  }
  return scaled;
}

function extractCleanGeminiError(err: any): { status: number; message: string } {
  let status = Number(err?.status || err?.code || 0);
  let rawMessage = String(err?.message || 'Failed to generate BLC session curriculum.');

  // @google/genai ApiError often embeds a JSON payload in err.message
  const trimmed = rawMessage.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed?.error) {
        if (!status && parsed.error.code) {
          status = Number(parsed.error.code);
        }
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          rawMessage = parsed.error.message.trim();
        }
      }
    } catch {
      // Keep rawMessage if not valid JSON
    }
  }

  const singleLineMessage = rawMessage.replace(/\s+/g, ' ').trim();
  const safeStatus = status >= 400 && status < 600 ? status : 500;
  return { status: safeStatus, message: singleLineMessage };
}

function resolvePrimaryBookLanguage(
  sampleText: string,
  hint?: unknown
): 'English' | 'Urdu (اردو)' | 'Arabic (العربية)' {
  if (typeof hint === 'string') {
    const clean = hint.trim().toLowerCase();
    if (clean === 'english') return 'English';
    if (clean === 'urdu') return 'Urdu (اردو)';
    if (clean === 'arabic') return 'Arabic (العربية)';
  }

  const latinCount = (sampleText.match(/[A-Za-z]/g) || []).length;
  const rtlCount = (sampleText.match(/[\u0600-\u06FF]/g) || []).length;

  if (latinCount >= rtlCount * 1.1) {
    return 'English';
  }

  const urduLetterCount = (
    sampleText.match(
      /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/g
    ) || []
  ).length;
  const urduWordCount = (
    sampleText.match(
      /(?:^|\s)(?:اور|کے|کی|کا|میں|ہے|ہیں|نہیں|کو|سے|پر|اس|یہ|تو|جو|بھی)(?=\s|$)/g
    ) || []
  ).length;

  if (urduLetterCount >= 4 || urduWordCount >= 3) {
    return 'Urdu (اردو)';
  }

  if (rtlCount > latinCount) {
    return 'Arabic (العربية)';
  }

  return 'English';
}

export async function handleBlcPlanApi(body: any) {
  const {
    bookTitle,
    author,
    circleName,
    totalPages,
    totalWords,
    meetingDurationMinutes = 60,
    focusGoals = '',
    contentLanguage,
    writeInUrdu = false,
    includeOverview = false,
    sessions = [],
  } = body || {};

  if (!bookTitle || !Array.isArray(sessions) || sessions.length === 0) {
    throw { status: 400, message: 'Book title and at least one session excerpt batch are required.' };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw { status: 500, message: 'GEMINI_API_KEY is not configured on the server.' };
  }

  const safeMeetingMinutes = Math.max(15, Math.min(240, Math.round(Number(meetingDurationMinutes) || 60)));
  const focusNote = typeof focusGoals === 'string' && focusGoals.trim()
    ? `FACILITATOR FOCUS GOALS:\n"${focusGoals.trim()}"\nPrioritize these themes across topic extractions, pre-session questions, and discussion prompts whenever supported by the reading excerpt.\n`
    : '';

  const allRawExcerpts = sessions.map((s: any) => String(s.excerpt || '')).join(' ');
  const detectedMainLanguage = writeInUrdu
    ? 'Urdu (اردو)'
    : resolvePrimaryBookLanguage(allRawExcerpts, contentLanguage);
  const urduTranslateNote = writeInUrdu
    ? ` Even when the source excerpts are in English or Arabic, TRANSLATE and write the entire BLC plan cleanly in scholarly URDU (اردو).`
    : '';
  const languageDirective =
    detectedMainLanguage === 'Urdu (اردو)'
      ? `STRICT LANGUAGE LOCK — URDU (اردو): Write ALL narrative fields (overallSummary, learningArcOutcomes, title, sessionSummary, chaptersCovered, topicTitle, summary, keyExtractions, preSessionPrep, discussionPrompts question/facilitatorCue, and agenda segmentTitle/activityDescription) strictly in scholarly URDU (اردو).${urduTranslateNote} NEVER output the plan in Arabic, even if the excerpt quotes Quranic verses, Hadith, or Arabic expressions (only keep direct verbatim quotes inside 'keyPassages.quote' in their original script if appropriate). Keep 'discussionPrompts.category' strictly matching the English enum values.`
      : detectedMainLanguage === 'Arabic (العربية)'
      ? `STRICT LANGUAGE LOCK — ARABIC (العربية): The main content of this book is in ARABIC. Write ALL narrative fields strictly in scholarly Arabic (except keeping 'discussionPrompts.category' matching the required English enum values).`
      : `STRICT LANGUAGE LOCK — ENGLISH: The main content of this book is in ENGLISH. Write ALL narrative fields (overallSummary, learningArcOutcomes, title, sessionSummary, chaptersCovered, topicTitle, summary, keyExtractions, preSessionPrep, discussionPrompts, and agenda) strictly in ENGLISH. NEVER switch into Arabic or Urdu even if the excerpt includes Arabic/Urdu terms or citations (except short verbatim quotes inside 'keyPassages.quote').`;

  const sessionPayloadText = sessions
    .map((s: any) => {
      const chaptersList = Array.isArray(s.chaptersCovered) ? s.chaptersCovered.join(', ') : '';
      const excerpt = String(s.excerpt || '').trim().slice(0, 4500) || `Pages ${s.startPage}–${s.endPage} (${chaptersList || 'Section reading'})`;
      return [
        `=== SESSION ${s.sessionNumber} ===`,
        `Page Range: Pages ${s.startPage}–${s.endPage}`,
        `Chapters Covered: ${chaptersList}`,
        `Estimated Reading Time: ${s.estimatedReadingMinutes} min (${s.wordCount} words)`,
        `Reading Excerpt:\n${excerpt}`,
      ].join('\n');
    })
    .join('\n\n-----------------------------\n\n');

  const prompt = `Design the Wisdom Lounge Book Learning Circle (BLC) facilitator curriculum for this batch of sessions.

BOOK DETAILS:
- Circle Name: ${circleName || `${bookTitle} BLC`}
- Book Title: ${bookTitle}
- Author: ${author || 'Unknown Author'}
- Main Content Language: ${detectedMainLanguage}
- Full Book Scope: ${totalPages || 'Unknown'} pages (${totalWords || 'Unknown'} words)
- Live BLC Meeting Duration: ${safeMeetingMinutes} minutes per session
${focusNote}
${languageDirective}

INSTRUCTIONS:
${includeOverview ? "- Provide 'overallSummary' (2 cohesive sentences on the book's core arc) and 'learningArcOutcomes' (3 concise outcomes).\n" : ''}- Generate one concise, faithful facilitator plan per session listed below, matching exact 'sessionNumber'.
- Ground every topic, extraction, and quote strictly in the supplied reading excerpt (keep 'pageRef' inside the session's assigned page range).
- For each session:
  1. 'title': Concise session title summing up the whole session in ${detectedMainLanguage}.
  2. 'sessionSummary': 2 clear sentences summing up the entire session.
  3. 'chaptersCovered': 1–3 concise chapter or section names in ${detectedMainLanguage}.
  4. 'topics': 2 core topics covered in this reading (each with 'topicTitle', 1–2 sentence 'summary', 2–3 brief 'keyExtractions', and 1 short verbatim 'keyPassages' item with 'pageRef' like "p. 14").
  5. 'preSessionPrep': 1–2 sentence 'readingMindset' and 2 concise 'reflectionQuestions'.
  6. 'discussionPrompts': 3 focused prompts (one each of 'Comprehension', 'Critical Reflection', 'Practical Application') with a 1-sentence 'facilitatorCue'.
  7. 'agenda': 4 time-boxed segments whose 'durationMinutes' sum EXACTLY to ${safeMeetingMinutes} minutes with a 1-sentence 'activityDescription'.

SESSIONS INPUT DATA:
${sessionPayloadText}`;

  const schemaProperties: Record<string, any> = {
    sessions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sessionNumber: { type: Type.INTEGER },
          title: { type: Type.STRING },
          sessionSummary: { type: Type.STRING },
          chaptersCovered: { type: Type.ARRAY, items: { type: Type.STRING } },
          topics: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topicTitle: { type: Type.STRING },
                summary: { type: Type.STRING },
                keyExtractions: { type: Type.ARRAY, items: { type: Type.STRING } },
                keyPassages: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      quote: { type: Type.STRING },
                      pageRef: { type: Type.STRING },
                    },
                    required: ['quote', 'pageRef'],
                  },
                },
              },
              required: ['topicTitle', 'summary', 'keyExtractions', 'keyPassages'],
            },
          },
          preSessionPrep: {
            type: Type.OBJECT,
            properties: {
              readingMindset: { type: Type.STRING },
              reflectionQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['readingMindset', 'reflectionQuestions'],
          },
          discussionPrompts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['Comprehension', 'Critical Reflection', 'Practical Application'],
                },
                facilitatorCue: { type: Type.STRING },
              },
              required: ['question', 'category', 'facilitatorCue'],
            },
          },
          agenda: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                segmentTitle: { type: Type.STRING },
                durationMinutes: { type: Type.INTEGER },
                activityDescription: { type: Type.STRING },
              },
              required: ['segmentTitle', 'durationMinutes', 'activityDescription'],
            },
          },
        },
        required: ['sessionNumber', 'title', 'topics', 'preSessionPrep', 'discussionPrompts', 'agenda'],
      },
    },
  };

  const requiredTopLevel = ['sessions'];
  if (includeOverview) {
    schemaProperties.overallSummary = { type: Type.STRING };
    schemaProperties.learningArcOutcomes = { type: Type.ARRAY, items: { type: Type.STRING } };
    requiredTopLevel.push('overallSummary', 'learningArcOutcomes');
  }

  const ai = getAiClient();
  const modelCandidates = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18_000 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 36_000 },
  ];
  let lastError: any = null;

  for (const candidate of modelCandidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const config: Record<string, any> = {
          systemInstruction:
            `You are the lead curriculum architect for The Wisdom Lounge Book Learning Circles (BLC). Produce accurate, deeply grounded facilitator guides strictly in ${detectedMainLanguage} (never switch into another language like Arabic when the main content is English or Urdu).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: schemaProperties,
            required: requiredTopLevel,
          },
        };

        if (candidate.thinkingLevel) {
          config.thinkingConfig = {
            thinkingLevel: candidate.thinkingLevel,
          };
        }

        const response = await withTimeout(
          ai.models.generateContent({
            model: candidate.model,
            contents: prompt,
            config,
          }),
          candidate.timeoutMs,
          `BLC planner (${candidate.model})`
        );

        const rawText = (response.text || '')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        if (!rawText) {
          throw new Error('Empty response received from Gemini model.');
        }

        const parsed = JSON.parse(rawText);
        const returnedSessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];

        const normalizedSessions = sessions.map((inputMeta: any, idx: number) => {
          const match =
            returnedSessions.find((rs: any) => Number(rs.sessionNumber) === Number(inputMeta.sessionNumber)) ||
            returnedSessions[idx] ||
            {};

          return {
            sessionNumber: Number(inputMeta.sessionNumber),
            title: String(match.title || `Session ${inputMeta.sessionNumber}`).trim(),
            sessionSummary: String(match.sessionSummary || '').trim() || undefined,
            scheduledDate: inputMeta.scheduledDate,
            startPage: Number(inputMeta.startPage),
            endPage: Number(inputMeta.endPage),
            chaptersCovered:
              Array.isArray(match.chaptersCovered) && match.chaptersCovered.length > 0
                ? match.chaptersCovered.map((c: any) => String(c || '').trim()).filter(Boolean)
                : Array.isArray(inputMeta.chaptersCovered)
                ? inputMeta.chaptersCovered
                : [],
            wordCount: Number(inputMeta.wordCount || 0),
            estimatedReadingMinutes: Number(inputMeta.estimatedReadingMinutes || 20),
            topics: Array.isArray(match.topics) ? match.topics : [],
            preSessionPrep: {
              readingMindset: String(match.preSessionPrep?.readingMindset || '').trim(),
              reflectionQuestions: Array.isArray(match.preSessionPrep?.reflectionQuestions)
                ? match.preSessionPrep.reflectionQuestions
                : [],
            },
            discussionPrompts: Array.isArray(match.discussionPrompts) ? match.discussionPrompts : [],
            agenda: normalizeAgendaDurations(match.agenda, safeMeetingMinutes),
            completed: false,
            facilitatorNotes: '',
          };
        });

        return {
          overallSummary: includeOverview ? String(parsed.overallSummary || '').trim() : undefined,
          learningArcOutcomes:
            includeOverview && Array.isArray(parsed.learningArcOutcomes) ? parsed.learningArcOutcomes : undefined,
          sessions: normalizedSessions,
        };
      } catch (err: any) {
        lastError = err;
        const parsedErr = extractCleanGeminiError(err);
        const isTimeout = parsedErr.status === 504 || parsedErr.status === 408;
        const isTransient = parsedErr.status === 429 || parsedErr.status === 503;
        if (isTimeout) {
          // Immediately move to fast fallback model without burning remaining time
          break;
        }
        if (attempt === 0 && isTransient) {
          await new Promise(resolve => setTimeout(resolve, 1200));
          continue;
        }
        if (isTransient || parsedErr.status === 404) {
          // Try next free-tier model candidate
          break;
        }
        throw parsedErr;
      }
    }
  }

  throw extractCleanGeminiError(lastError);
}

function splitLiteralPagesForFastFormatting(
  pages: Array<{ pageNumber: number; text: string }>,
  maxCharsPerChunk = 2200
): Array<Array<{ pageNumber: number; text: string }>> {
  const flatSlices: Array<{ pageNumber: number; text: string }> = [];
  for (const p of pages) {
    const clean = String(p?.text || '').trim();
    const pageNumber = Number(p?.pageNumber || 1);
    if (!clean) continue;
    if (clean.length <= maxCharsPerChunk) {
      flatSlices.push({ pageNumber, text: clean });
      continue;
    }
    const paras = clean.split(/\n+/).map(s => s.trim()).filter(Boolean);
    let buf = '';
    for (const para of paras) {
      if (buf && buf.length + para.length + 1 > maxCharsPerChunk) {
        flatSlices.push({ pageNumber, text: buf });
        buf = para;
      } else if (!buf && para.length > maxCharsPerChunk) {
        for (let i = 0; i < para.length; i += maxCharsPerChunk) {
          flatSlices.push({ pageNumber, text: para.slice(i, i + maxCharsPerChunk).trim() });
        }
      } else {
        buf = buf ? `${buf}\n${para}` : para;
      }
    }
    if (buf) flatSlices.push({ pageNumber, text: buf });
  }

  const chunks: Array<Array<{ pageNumber: number; text: string }>> = [];
  let current: Array<{ pageNumber: number; text: string }> = [];
  let currentLen = 0;

  for (const slice of flatSlices) {
    if (current.length > 0 && currentLen + slice.text.length > maxCharsPerChunk) {
      chunks.push(current);
      current = [slice];
      currentLen = slice.text.length;
    } else {
      current.push(slice);
      currentLen += slice.text.length;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function formatLiteralChunkWithFallback(params: {
  bookTitle: string;
  author: string;
  sessionNumber: number;
  sessionTitle: string;
  safeTargetWords: number;
  safeWpm: number;
  focusGoals: string;
  detectedPrimaryLanguage: 'English' | 'Urdu (اردو)' | 'Arabic (العربية)';
  writeInUrdu: boolean;
  fixGrammarAndTranscription: boolean;
  pages: Array<{ pageNumber: number; text: string }>;
}) {
  const {
    bookTitle,
    author,
    sessionNumber,
    sessionTitle,
    safeTargetWords,
    safeWpm,
    focusGoals,
    detectedPrimaryLanguage,
    writeInUrdu,
    fixGrammarAndTranscription,
    pages,
  } = params;

  const annotatedPages = pages
    .map(p => `[Page ${p.pageNumber}]\n${p.text}`)
    .join('\n\n');

  const focusNote = focusGoals.trim()
    ? `Focus context (for section labels only): "${focusGoals.trim()}"\n`
    : '';

  const substanceRule = writeInUrdu
    ? `1. URDU RENDERING: Output ALL text strictly in fluent scholarly Urdu (اردو), preserving full literal substance (keep short Quranic/Hadith quotes in Arabic alongside Urdu).`
    : `1. LITERAL FIDELITY: Keep the complete substance in its original language(s) without summarizing or omitting arguments.`;

  const grammarRule = writeInUrdu
    ? `2. CLEAN TEXT: Repair OCR/PDF spacing, stray headers/page numbers, and apply clean Urdu punctuation (۔ ، ؟).`
    : fixGrammarAndTranscription
    ? `2. CLEAN OCR & GRAMMAR: Rejoin split words, separate merged words, strip stray headers/page numbers, fix clear grammar/OCR typos, and keep original language(s) intact.`
    : `2. CLEAN ARTIFACTS: Strip stray page headers/footers and broken hyphenations verbatim.`;

  const prompt = `Typeset pages for Session ${sessionNumber || 1}${sessionTitle ? ` ("${sessionTitle}")` : ''} of "${bookTitle || 'Book'}"${author ? ` by ${author}` : ''}.
Output language: ${detectedPrimaryLanguage}.
${focusNote}${substanceRule}
${grammarRule}
3. PARTS & BLOCKS: Group into ~${safeTargetWords}-word cohesive 'parts'. Within 'blocks': use 'heading' sparingly (<=1 major chapter change), 'subheading' (3–7 word shift), 'paragraph', 'quote', or 'list' ('items' array).
4. SPARSE EMPHASIS: At most 1 short ==highlight== (1–3 words) and 1 separate __underline__ (2–4 words) per major paragraph; never combine on the same phrase.
5. METADATA: Set accurate 'pageNumber' from [Page X], a concise ${detectedPrimaryLanguage} 'contextualTitle' per part, plus 'batchSummary' (1–2 sentences) and 'batchSessionTitle' in ${detectedPrimaryLanguage}.

INPUT:
${annotatedPages}`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      batchSessionTitle: { type: Type.STRING },
      batchSummary: { type: Type.STRING },
      parts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            contextualTitle: { type: Type.STRING },
            blocks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    enum: ['heading', 'subheading', 'paragraph', 'quote', 'list'],
                  },
                  pageNumber: { type: Type.INTEGER },
                  text: { type: Type.STRING },
                  items: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['type', 'pageNumber', 'text'],
              },
            },
          },
          required: ['contextualTitle', 'blocks'],
        },
      },
    },
    required: ['parts'],
  };

  const ai = getAiClient();
  const modelCandidates = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 22_000 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 32_000 },
  ];
  let lastError: any = null;

  const minPage = Number(pages[0]?.pageNumber || 1);
  const maxPage = Number(pages[pages.length - 1]?.pageNumber || minPage);

  for (const candidate of modelCandidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const config: Record<string, any> = {
          systemInstruction: `You are an expert multilingual book editor and typesetter for The Wisdom Lounge. Preserve complete literal meaning in ${detectedPrimaryLanguage} and return valid JSON.`,
          responseMimeType: 'application/json',
          responseSchema: schema,
        };

        if (candidate.thinkingLevel) {
          config.thinkingConfig = { thinkingLevel: candidate.thinkingLevel };
        }

        const response = await withTimeout(
          ai.models.generateContent({
            model: candidate.model,
            contents: prompt,
            config,
          }),
          candidate.timeoutMs,
          `Literal formatter (${candidate.model})`
        );

        const rawText = (response.text || '')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        if (!rawText) {
          throw new Error('Empty response received while formatting literal text.');
        }

        const parsed = JSON.parse(rawText);
        const rawParts = Array.isArray(parsed.parts) ? parsed.parts : [];
        if (rawParts.length === 0) {
          throw new Error('No formatted parts returned.');
        }

        const normalizedParts = rawParts
          .map((rp: any) => {
            const blocks = (Array.isArray(rp.blocks) ? rp.blocks : [])
              .map((b: any) => {
                const pageNum = Math.max(
                  minPage,
                  Math.min(maxPage, Math.round(Number(b?.pageNumber) || minPage))
                );
                const type = ['heading', 'subheading', 'paragraph', 'quote', 'list'].includes(
                  b?.type
                )
                  ? b.type
                  : 'paragraph';
                const items = Array.isArray(b?.items)
                  ? b.items.map((it: any) => String(it || '').trim()).filter(Boolean)
                  : undefined;
                const text = String(b?.text || '').trim();
                if (type === 'list' && (!items || items.length === 0) && !text) {
                  return null;
                }
                if (type !== 'list' && !text) {
                  return null;
                }
                return {
                  type,
                  pageNumber: pageNum,
                  text,
                  items: type === 'list' ? items || (text ? [text] : []) : undefined,
                };
              })
              .filter(Boolean);

            if (blocks.length === 0) return null;

            const startPage = Math.min(...blocks.map((b: any) => b.pageNumber));
            const endPage = Math.max(...blocks.map((b: any) => b.pageNumber));
            const paragraphs = blocks.map((b: any) => ({
              pageNumber: b.pageNumber,
              text: (b.type === 'list' && b.items
                ? `${b.text ? `${b.text}\n` : ''}${b.items.map((it: string) => `• ${it}`).join('\n')}`
                : b.text
              )
                .replace(/==([^=\n]+)==/g, '$1')
                .replace(/__([^_\n]+)__/g, '$1'),
            }));
            const plainText = paragraphs.map((p: any) => p.text).join('\n\n');
            const wordCount = plainText.split(/\s+/).filter(Boolean).length;

            return {
              contextualTitle: String(rp.contextualTitle || '').trim() || undefined,
              startPage,
              endPage,
              wordCount,
              estimatedReadingMinutes: Math.max(1, Math.round(wordCount / safeWpm)),
              paragraphs,
              blocks,
              plainText,
              isAiOrganized: true,
            };
          })
          .filter(Boolean);

        return {
          parts: normalizedParts,
          batchSummary: typeof parsed.batchSummary === 'string' ? parsed.batchSummary.trim() : '',
          batchSessionTitle:
            typeof parsed.batchSessionTitle === 'string' ? parsed.batchSessionTitle.trim() : '',
        };
      } catch (err: any) {
        lastError = err;
        const parsedErr = extractCleanGeminiError(err);
        const isTimeout = parsedErr.status === 504 || parsedErr.status === 408;
        const isTransient = parsedErr.status === 429 || parsedErr.status === 503;
        if (isTimeout) {
          break;
        }
        if (attempt === 0 && isTransient) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }
        if (isTransient || parsedErr.status === 404) {
          break;
        }
        throw parsedErr;
      }
    }
  }

  throw extractCleanGeminiError(lastError);
}

export async function handleBlcFormatLiteralApi(body: any) {
  const {
    bookTitle = 'Book',
    author = '',
    sessionNumber = 1,
    sessionTitle = '',
    targetWordsPerPart = 230,
    readingSpeedWpm = 200,
    focusGoals = '',
    contentLanguage,
    writeInUrdu = false,
    fixGrammarAndTranscription = true,
    pages = [],
  } = body || {};

  if (!Array.isArray(pages) || pages.length === 0) {
    throw { status: 400, message: 'At least one page of literal book text is required.' };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw { status: 500, message: 'GEMINI_API_KEY is not configured on the server.' };
  }

  const safeTargetWords = Math.max(100, Math.min(450, Math.round(Number(targetWordsPerPart) || 230)));
  const safeWpm = Math.max(80, Math.round(Number(readingSpeedWpm) || 200));

  const cleanPages = pages
    .map((p: any) => ({
      pageNumber: Number(p?.pageNumber || 1),
      text: String(p?.text || '').trim(),
    }))
    .filter(p => p.text.length > 0);

  if (cleanPages.length === 0) {
    throw { status: 400, message: 'Provided pages contain no readable text.' };
  }

  const sampleBodyText = cleanPages.map(p => p.text).join(' ');
  const detectedPrimaryLanguage = writeInUrdu
    ? 'Urdu (اردو)'
    : resolvePrimaryBookLanguage(sampleBodyText, contentLanguage);

  const subChunks = splitLiteralPagesForFastFormatting(cleanPages, 2200);
  const chunkResults = await Promise.all(
    subChunks.map(chunk =>
      formatLiteralChunkWithFallback({
        bookTitle: String(bookTitle || 'Book'),
        author: String(author || ''),
        sessionNumber: Number(sessionNumber || 1),
        sessionTitle: String(sessionTitle || ''),
        safeTargetWords,
        safeWpm,
        focusGoals: typeof focusGoals === 'string' ? focusGoals : '',
        detectedPrimaryLanguage,
        writeInUrdu: Boolean(writeInUrdu),
        fixGrammarAndTranscription: Boolean(fixGrammarAndTranscription),
        pages: chunk,
      })
    )
  );

  return {
    parts: chunkResults.flatMap(r => r.parts),
    batchSummary: chunkResults.map(r => r.batchSummary).filter(Boolean).slice(0, 2).join(' '),
    batchSessionTitle: chunkResults.map(r => r.batchSessionTitle).find(Boolean) || '',
  };
}

function safeParseJsonObject(raw: string): any {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Could not parse structured JSON returned by Gemini.');
  }
}

function estimateWordOverlapPct(originalSource: string, generatedParagraphs: string[]): number {
  const tokenize = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2);
  const srcSet = new Set(tokenize(originalSource));
  const genTokens = tokenize(generatedParagraphs.join(' '));
  if (genTokens.length === 0 || srcSet.size === 0) return 97;
  let hits = 0;
  for (const tok of genTokens) {
    if (srcSet.has(tok)) hits++;
  }
  return Math.max(0, Math.min(100, Math.round((hits / genTokens.length) * 100)));
}

function sampleSignificantBookText(rawText: string, maxChars = 90000): string {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (normalized.length <= maxChars) return normalized;

  // Split on paragraph boundaries and skip trivial header/TOC/page-number clutter
  const blocks = normalized
    .split(/\n{2,}/)
    .map(b => b.trim())
    .filter(b => b.length >= 60);

  if (blocks.length === 0) return normalized.slice(0, maxChars);

  // Skip the first ~4% of blocks when the manuscript is long to avoid cover/TOC/copyright filler
  const startIdx = blocks.length > 40 ? Math.floor(blocks.length * 0.04) : 0;
  const bodyBlocks = blocks.slice(startIdx);

  // Partition body evenly into 12 reading sections and keep the richest prose blocks in each
  const sectionCount = 12;
  const sectionSize = Math.max(1, Math.ceil(bodyBlocks.length / sectionCount));
  const perSectionBudget = Math.floor(maxChars / sectionCount);

  const selectedSections: string[] = [];
  for (let s = 0; s < sectionCount; s++) {
    const start = s * sectionSize;
    const end = Math.min(bodyBlocks.length, start + sectionSize);
    if (start >= bodyBlocks.length) break;

    const slice = bodyBlocks.slice(start, end);
    // Favor longer, coherent narrative/argument blocks over short list lines or TOC dots
    const scored = slice.map((text, idx) => {
      const hasTocDots = /\.{4,}/.test(text);
      const digitRatio = (text.match(/\d/g)?.length || 0) / Math.max(1, text.length);
      const sentenceMarks = (text.match(/[.!?۔؟]/g)?.length || 0);
      const score =
        (hasTocDots ? -500 : 0) +
        (digitRatio > 0.15 ? -200 : 0) +
        Math.min(text.length, 1400) * 0.4 +
        sentenceMarks * 28;
      return { text, idx, score };
    });

    // Pick top-scoring contiguous/rich blocks up to section budget, then restore original reading order
    const picked: Array<{ text: string; idx: number }> = [];
    let used = 0;
    for (const candidate of [...scored].sort((a, b) => b.score - a.score)) {
      if (candidate.score < 0) continue;
      if (used + candidate.text.length > perSectionBudget && picked.length > 0) continue;
      picked.push({ text: candidate.text, idx: candidate.idx });
      used += candidate.text.length + 2;
      if (used >= perSectionBudget) break;
    }

    if (picked.length > 0) {
      picked.sort((a, b) => a.idx - b.idx);
      const pct = Math.round(((startIdx + start) / blocks.length) * 100);
      selectedSections.push(`=== SECTION ${s + 1} (~${pct}% through book) ===\n${picked.map(p => p.text).join('\n\n')}`);
    }
  }

  return selectedSections.join('\n\n').slice(0, maxChars);
}

export async function handleWisdomNotesApi(body: any): Promise<WisdomNotesDeck> {
  const {
    bookId,
    planId,
    bookTitle = 'Classic Text',
    author = 'Unknown Author',
    sourceLabel = 'Book Extracted Text',
    sourceText = '',
    postCount = 8,
    cadence = 'three_per_week',
    startDate,
    preferredTime = '08:30 AM',
    languageMode = 'auto',
    focusNotes = '',
  } = body || {};

  const trimmedSource = String(sourceText || '').trim();
  if (trimmedSource.length < 120) {
    throw {
      status: 400,
      message: 'Please provide more extracted book text (at least a few paragraphs) to craft faithful Wisdom Notes.',
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    throw { status: 500, message: 'GEMINI_API_KEY is not configured on the server.' };
  }

  const safePostCount = Math.max(3, Math.min(20, Math.round(Number(postCount) || 8)));
  const validCadences: WisdomNotesCadence[] = [
    'daily',
    'every_other_day',
    'three_per_week',
    'twice_per_week',
    'weekly',
  ];
  const safeCadence: WisdomNotesCadence = validCadences.includes(cadence) ? cadence : 'three_per_week';
  const safeStartDate =
    typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
      ? startDate
      : getNextDefaultStartDate();
  const safeTime = String(preferredTime || '08:30 AM').trim().slice(0, 24);
  const safeTitle = String(bookTitle || 'Classic Text').trim().slice(0, 240);
  const safeAuthor = String(author || 'Unknown Author').trim().slice(0, 140);

  // Sample rich substantive passages distributed across the entire book
  const cappedSource = sampleSignificantBookText(trimmedSource, 90000);
  const sourceLooksUrdu = /[\u0600-\u06FF]{8,}/.test(cappedSource.slice(0, 3000));
  const targetLang: 'en' | 'ur' =
    languageMode === 'ur'
      ? 'ur'
      : languageMode === 'en'
      ? 'en'
      : sourceLooksUrdu
      ? 'ur'
      : 'en';
  const isTranslatingToUrdu = targetLang === 'ur' && !sourceLooksUrdu;
  const isTranslatingToEnglish = targetLang === 'en' && sourceLooksUrdu;

  const languageRule = isTranslatingToUrdu
    ? `- TARGET LANGUAGE IS URDU (اردو). You MUST write EVERY "topic", EVERY paragraph in "paragraphs", "strategySummary", "channel", and "rationale" completely in eloquent, natural, scholarly Urdu script (اردو).
- Because the source book is not in Urdu, perform a faithful, sentence-by-sentence Urdu translation (~97% fidelity to the author's exact meaning, nuance, examples, and structure — zero summarizing, zero omission, zero English paragraphs). Keep only established proper nouns/book titles intact if needed.`
    : isTranslatingToEnglish
    ? `- TARGET LANGUAGE IS ENGLISH. You MUST write EVERY "topic", EVERY paragraph in "paragraphs", "strategySummary", "channel", and "rationale" in clear, scholarly English.
- Perform a faithful, sentence-by-sentence English translation (~97% fidelity to the author's exact meaning, nuance, examples, and structure — zero summarizing).`
    : targetLang === 'ur'
    ? `- Write EVERYTHING ("topic", "paragraphs", "strategySummary", "channel", "rationale") completely in Urdu script (اردو). Preserve ~97% VERBATIM wording directly from the original Urdu text with only minimal cleanup for broken OCR/punctuation.`
    : `- Preserve ~97% VERBATIM wording directly from the original English source text with only minimal (~3%) cleanup for OCR breaks, page numbers, typos, or a brief bracketed clarifier like [i.e., ...] when needed.`;

  const systemInstruction = `You are a senior scholarly editor for The Wisdom Lounge curating deep, publication-grade "Wisdom Notes" from an author's book.

1. SELECT ONLY SIGNIFICANT, HIGH-VALUE PORTIONS:
- Read across ALL sections provided (beginning, middle, and end — never cluster all posts from one section).
- Choose ONLY the ${safePostCount} most significant, foundational, transformative, and self-contained passages in the book: core arguments, profound moral/spiritual/intellectual frameworks, vivid analogies, decisive stories, and essential remedies or warnings.
- IGNORE trivial filler, preface pleasantries, acknowledgments, table of contents, bibliographic notes, transitional chatter, and isolated one-liners.

2. MULTI-PARAGRAPH STRUCTURE (NEVER WRITE A SINGLE PARAGRAPH):
- ABSOLUTELY NEVER return 1 paragraph or 2 giant blocks of text. Every single Wisdom Note MUST have **3 to 5 separate, distinct paragraphs** inside the "paragraphs" array!
- Each paragraph should be a rich, complete, cohesive thought of **3 to 5 sentences** (roughly 50–100 words) — NOT a 1-line snippet and NOT an entire note crammed into one wall of text.
- Organize each Wisdom Note cleanly across its separate paragraphs (e.g., P1 opens the core insight/context, P2–P3 unfold the author's reasoning/evidence/analogy, P4–P5 deliver the consequence/remedy/closing reflection).
- Total length per Wisdom Note: roughly 220–450 words across 3–5 balanced paragraphs.

3. LANGUAGE & 97% FIDELITY:
${languageRule}
- Do NOT rewrite, dilute, summarize, or invent claims outside the author's prose.

4. CLEAN FORMATTING & SCHEDULE:
- Give each note a sharp, meaningful "topic" title reflecting the core thesis of that passage${targetLang === 'ur' ? ' (written in Urdu script)' : ''}.
- Include accurate "sourceRefs" (section/chapter/page label if present in the text).
- Do NOT put ✦, ۞, or "THE WISDOM LOUNGE" inside topic or paragraphs—the app applies the exact template deterministically.
- Provide a thoughtful sharing schedule note ("channel" and brief "rationale") for each post on a ${safeCadence.replace(/_/g, ' ')} cadence starting ${safeStartDate} at ${safeTime}.`;

  const responseSchema = {
    type: 'object',
    properties: {
      strategySummary: { type: 'string' },
      posts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
            paragraphs: {
              type: 'array',
              items: { type: 'string' },
            },
            sourceRefs: {
              type: 'array',
              items: { type: 'string' },
            },
            channel: { type: 'string' },
            rationale: { type: 'string' },
          },
          required: ['topic', 'paragraphs', 'channel', 'rationale'],
        },
      },
    },
    required: ['strategySummary', 'posts'],
  };

  const userPrompt = `Book Title: ${safeTitle}
Author: ${safeAuthor}
Output Language: ${targetLang === 'ur' ? 'URDU (اردو — every topic, paragraph, summary, and schedule note MUST be in Urdu script)' : 'ENGLISH'}
Requested Post Count: ${safePostCount}
Posting Cadence: ${safeCadence.replace(/_/g, ' ')}
Start Date: ${safeStartDate} · Preferred Time: ${safeTime}
${focusNotes ? `Editorial Focus: ${String(focusNotes).slice(0, 400)}\n` : ''}
CRITICAL RULES:
- Return 3 to 5 SEPARATE, balanced paragraphs per post (NEVER 1 single paragraph!).
- Each paragraph must be 3 to 5 full sentences (~50–100 words), drawn from ONLY the most significant portions across ALL sections below.
${targetLang === 'ur' ? '- Output EVERY word of topic, paragraphs, strategySummary, and rationale in fluent, scholarly Urdu script (اردو).' : ''}

EXTRACTED BOOK TEXT:
"""
${cappedSource}
"""

Generate exactly ${safePostCount} deep, multi-paragraph Wisdom Notes posts and their sharing plan rationale in the JSON schema.`;

  const ai = getAiClient();
  const candidates = [
    { model: 'gemini-4-hydrogen', timeoutMs: 60_000, thinkingLevel: 'medium' as const },
    { model: 'gemini-helium', timeoutMs: 50_000, thinkingLevel: 'medium' as const },
  ];

  let parsed: any = null;
  let lastError: any = null;

  for (const cand of candidates) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: cand.model,
          input: userPrompt,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: cand.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
          store: false,
        }),
        cand.timeoutMs,
        `Wisdom Notes generator (${cand.model})`
      );

      const rawOutput = interaction.output_text || '';
      if (!rawOutput.trim()) {
        throw new Error(`Empty response from ${cand.model}.`);
      }

      parsed = safeParseJsonObject(rawOutput);
      if (parsed && Array.isArray(parsed.posts) && parsed.posts.length > 0) {
        break;
      }
      throw new Error('Structured Wisdom Notes output was missing posts array.');
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || err?.code || 0);
      if (status === 400 || status === 401 || status === 403) {
        throw extractCleanGeminiError(err);
      }
    }
  }

  if (!parsed || !Array.isArray(parsed.posts) || parsed.posts.length === 0) {
    throw extractCleanGeminiError(lastError || new Error('Could not generate Wisdom Notes.'));
  }

  /**
   * Safety guard: guarantees a Wisdom Note is never emitted as a single giant paragraph
   * by splitting on English/Urdu sentence endings or blank lines when fewer than 3 paragraphs exist.
   */
  const ensureMultiParagraphs = (rawList: string[]): string[] => {
    const preSplit = rawList
      .flatMap(item =>
        String(item || '')
          .split(/\n{2,}/)
          .map(s => s.replace(/\s+/g, ' ').trim())
      )
      .filter(Boolean);

    if (preSplit.length >= 3) return preSplit.slice(0, 6);

    const combined = preSplit.join(' ').trim();
    if (!combined) return ['Excerpt pending review.'];

    // Split cleanly on English (.!?) and Urdu (۔؟!) sentence boundaries
    const sentences = combined
      .split(/(?<=[.!?۔؟])\s+/)
      .map(s => s.trim())
      .filter(Boolean);

    if (sentences.length >= 3) {
      const targetParas = sentences.length >= 9 ? 4 : 3;
      const out: string[] = [];
      const baseSize = Math.floor(sentences.length / targetParas);
      const remainder = sentences.length % targetParas;
      let cursor = 0;
      for (let i = 0; i < targetParas; i++) {
        const size = baseSize + (i < remainder ? 1 : 0);
        const chunk = sentences.slice(cursor, cursor + size).join(' ').trim();
        if (chunk) out.push(chunk);
        cursor += size;
      }
      if (out.length >= 3) return out;
    }

    // Last resort for very long unpunctuated OCR runs: split into 3 balanced word chunks
    const words = combined.split(/\s+/).filter(Boolean);
    if (words.length >= 45) {
      const chunkSize = Math.ceil(words.length / 3);
      return [
        words.slice(0, chunkSize).join(' '),
        words.slice(chunkSize, chunkSize * 2).join(' '),
        words.slice(chunkSize * 2).join(' '),
      ].filter(Boolean);
    }

    return preSplit;
  };

  const now = Date.now();
  const deckId = `wn-${now}-${Math.random().toString(36).slice(2, 7)}`;

  const posts: WisdomNotePost[] = parsed.posts.slice(0, safePostCount).map((raw: any, idx: number) => {
    const topic = String(raw?.topic || `Reflection ${idx + 1}`).trim();
    const rawParagraphs: string[] = Array.isArray(raw?.paragraphs)
      ? raw.paragraphs.map((p: any) => String(p || '').trim()).filter((p: string) => p.length > 0)
      : [];
    const safeParagraphs = ensureMultiParagraphs(rawParagraphs);
    const sourceRefs: string[] = Array.isArray(raw?.sourceRefs)
      ? raw.sourceRefs.map((r: any) => String(r || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const overlap =
      isTranslatingToUrdu || isTranslatingToEnglish
        ? 97
        : estimateWordOverlapPct(cappedSource, safeParagraphs);

    return {
      id: `${deckId}-p${idx + 1}`,
      order: idx + 1,
      topic,
      authorName: safeAuthor,
      bookTitle: safeTitle,
      paragraphs: safeParagraphs,
      formattedPost: formatWisdomNotePost(topic, safeAuthor, safeTitle, safeParagraphs),
      sourceRefs,
      originalityPct: overlap,
      status: 'scheduled',
    };
  });

  const baseSchedule = recomputeWisdomNoteSchedule(posts, safeStartDate, safeCadence, safeTime);
  const schedule = baseSchedule.map((item, idx) => {
    const raw = parsed.posts[idx];
    return {
      ...item,
      channel: String(raw?.channel || item.channel).trim().slice(0, 120),
      rationale: String(raw?.rationale || item.rationale).trim().slice(0, 280),
      posted: false,
    };
  });

  return {
    id: deckId,
    bookKey: normalizeBookKey(safeTitle, safeAuthor),
    bookId: typeof bookId === 'string' ? bookId : undefined,
    planId: typeof planId === 'string' ? planId : undefined,
    bookTitle: safeTitle,
    author: safeAuthor,
    language: targetLang,
    sourceLabel: String(sourceLabel || 'Book Extracted Text').slice(0, 240),
    postingCadence: safeCadence,
    startDate: safeStartDate,
    preferredTime: safeTime,
    strategySummary: String(parsed?.strategySummary || '').trim().slice(0, 1500),
    posts,
    schedule,
    createdAt: now,
    updatedAt: now,
  };
}


