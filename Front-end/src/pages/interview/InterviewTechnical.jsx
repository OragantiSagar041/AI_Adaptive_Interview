import React, { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Video, ArrowRight, ShieldAlert, Cpu, AlertTriangle, RefreshCw, Sparkles, CheckCircle2, AlertCircle, Lightbulb, X, Award } from 'lucide-react'
import { useInterviewSession } from './useInterviewSession'
import DeviceCheckModal from '../../components/DeviceCheckModal'
import ProctoringAlerts from '../../components/interview/ProctoringAlerts'
import { API_BASE_URL } from '../../apiConfig'
import { candidateFetch } from '../../utils/candidateAuth'
import api from '../../utils/api'
import '../../Interview.css'
import { motion } from 'framer-motion'
import AccessDeniedScreen from '../../components/interview/AccessDeniedScreen'
import { setupMonacoIntelliSense, MONACO_EDITOR_OPTIONS } from '../../utils/monacoConfig'
import { formatCodingValue } from './interviewUtils'
const MonacoEditor = lazy(() => import('@monaco-editor/react'))

export const InterviewTechnical = () => {
  const interviewType = 'Technical';
  const codeAnswersRef = useRef({})
  const [aiFeedbackCount, setAiFeedbackCount] = useState(0)
  const [gettingAIFeedback, setGettingAIFeedback] = useState(false)
  const [aiFeedbackModalOpen, setAiFeedbackModalOpen] = useState(false)
  const [latestAIFeedback, setLatestAIFeedback] = useState(null)
  const [limitExceededToast, setLimitExceededToast] = useState(false)

  const startRoundTwo = async ({
    verbalQuestionsLength,
    savedIndex,
    interviewId,
    setQuestions,
    setCurrentQuestionIndex,
    setCodingRoundLoading,
    setCodingRoundData,
    setSelectedLanguage,
    setCodeAnswer
  }) => {
    setCodingRoundLoading(true)
    try {
      // LLM task generation can take 30-90s — override the default 50s timeout
      const payload = await api.post(`/coding-round/start`, { interview_id: interviewId }, { timeout: 120000 }).then(r => r.data)

      const task = payload.coding_round?.task || {}
      const recommendedLang = task.recommended_language || 'python'
      setSelectedLanguage(recommendedLang)
      setCodingRoundData(payload)

      const constraintsArray = Array.isArray(task.constraints) ? task.constraints : (task.constraints ? [task.constraints] : [])
      const constraintsText = constraintsArray.join(' | ')
      const questionText = [
        `🖥️ CODING ROUND — ${task.title || 'Coding Challenge'}`,
        '',
        task.description || '',
        task.input_format ? `\nInput: ${task.input_format}` : '',
        task.output_format ? `Output: ${task.output_format}` : '',
        constraintsText ? `\nConstraints: ${constraintsText}` : '',
      ].filter(Boolean).join('\n')

      const codingQ = {
        id: verbalQuestionsLength + 1,
        text: questionText,
        question: questionText,
        type: 'coding',
        category: 'Coding',
        difficulty: task.difficulty || 'Medium',
        title: task.title,
        description: task.description,
        input_format: task.input_format,
        constraints: task.constraints,
        output_format: task.output_format,
        examples: task.examples,
        codingTask: task,
        codingTests: payload.tests || []
      }
      setQuestions(prev => [...prev, codingQ])

      const targetIndex = (savedIndex !== null && savedIndex >= verbalQuestionsLength) ? savedIndex : verbalQuestionsLength
      setCurrentQuestionIndex(targetIndex)
    } catch (err) {
      console.error('Coding round start failed:', err)
      throw err
    } finally {
      setCodingRoundLoading(false)
    }
  }

  const renderRoundTwoUI = (session) => {
    const {
      globalCountdown,
    totalDuration,
      compiling,
      setCompiling,
      activeRightTab,
      setActiveRightTab,
      selectedLanguage,
      setSelectedLanguage,
      codeAnswer,
      setCodeAnswer,
      activeConsoleTab,
      setActiveConsoleTab,
      runResultData,
      setRunResultData,
      evaluatedCount,
      selectedTestCase,
      setSelectedTestCase,
      codeOutput,
      setCodeOutputState,
      consoleOutput,
      setConsoleOutput,
      codingTask,
      codingRoundData,
      transcriptionText,
      interimTranscriptText,
      interviewId,
      sessionDetail,
      sessionId,
      setUploadingText,
      setUploadPercentage,
      handleSubmitInterview,
      showDeviceCheck,
      setShowDeviceCheck,
      promptScreenShare
    } = session

    const handleRunCode = async () => {
      if (compiling) return
      setCompiling(true)
      setCodeOutputState("Compiling and executing code...")
      setRunResultData(null)
      setConsoleOutput(`Compiling and executing code...\nLanguage: ${selectedLanguage}\nRunning tests...`)

      const extractStdout = (code, lang) => {
        let outputs = []
        if (!code) return ""
        const lines = code.split('\n')

        if (lang === 'python') {
          for (let line of lines) {
            const match = line.match(/^\s*print\s*\(\s*(['"`])(.*?)\1\s*\)/)
            if (match) {
              outputs.push(match[2])
            } else {
              const simpleMatch = line.match(/^\s*print\s*\(\s*([a-zA-Z0-9_+\-*/\s]+)\s*\)/)
              if (simpleMatch) {
                const val = simpleMatch[1].trim()
                try {
                  if (/^[0-9\s+\-*/()]+$/.test(val)) {
                    outputs.push(Function(`return (${val})`)())
                  } else {
                    outputs.push(val)
                  }
                } catch (e) {
                  outputs.push(val)
                }
              }
            }
          }
        } else if (lang === 'javascript') {
          for (let line of lines) {
            const match = line.match(/^\s*console\.log\s*\(\s*(['"`])(.*?)\1\s*\)/)
            if (match) {
              outputs.push(match[2])
            } else {
              const simpleMatch = line.match(/^\s*console\.log\s*\(\s*([a-zA-Z0-9_+\-*/\s()]+)\s*\)/)
              if (simpleMatch) {
                const val = simpleMatch[1].trim()
                try {
                  if (/^[0-9\s+\-*/()]+$/.test(val)) {
                    outputs.push(Function(`return (${val})`)())
                  } else {
                    outputs.push(val)
                  }
                } catch (e) {
                  outputs.push(val)
                }
              }
            }
          }
        } else if (lang === 'cpp') {
          for (let line of lines) {
            if (line.includes("cout")) {
              const matches = [...line.matchAll(/(?:<<\s*)(?:(["'`])(.*?)\1|([a-zA-Z0-9_+\-*/\s()]+))/g)]
              let lineOutput = ""
              for (let m of matches) {
                const strVal = m[2]
                const rawVal = m[3]
                if (strVal !== undefined) {
                  lineOutput += strVal
                } else if (rawVal !== undefined) {
                  const trimmed = rawVal.trim()
                  if (trimmed !== "endl" && trimmed !== "std::endl") {
                    try {
                      if (/^[0-9\s+\-*/()]+$/.test(trimmed)) {
                        lineOutput += Function(`return (${trimmed})`)()
                      } else {
                        lineOutput += trimmed
                      }
                    } catch (e) {
                      lineOutput += trimmed
                    }
                  }
                }
              }
              if (lineOutput) {
                outputs.push(lineOutput)
              }
            }
          }
        }
        return outputs.length > 0 ? outputs.join('\n') : null
      }

      const iid = interviewId || sessionDetail?.interview_id || sessionId
      const userStdout = extractStdout(codeAnswer, selectedLanguage)
      let errorText = ''

      try {
        const payload = await api.post(`/coding-round/run`, {
          interview_id: iid,
          code: codeAnswer,
          language: selectedLanguage,
          explanation: transcriptionText
        }).then(r => r.data)

        setRunResultData(payload.run_result || null)

        let passedOutputStr = "Code Execution Result:\n";
        let executionError = payload?.run_result?.runtime_error || payload?.run_result?.compiler_error || '';

        const totalTests = codingRoundData?.coding_round?.task?.test_cases?.length || 14;
        let realTestOutput = '';

        if (executionError) {
          realTestOutput = `❌ Execution Error\nPassed 0 / ${totalTests} Test Cases\n\nError:\n${executionError}\n\n--------------------------------------------------\n\n`;
        } else if (payload?.run_result?.visible_results?.length) {
          const passedCount = payload.run_result.visible_results.filter(r => r.passed).length + (payload.run_result.hidden_summary?.passed || 0);
          const allPassed = passedCount === totalTests;

          realTestOutput = `${allPassed ? '✅ All Tests Passed!' : '❌ Some Tests Failed'}\nPassed ${passedCount} / ${totalTests} Test Cases\n\n`;
          realTestOutput += payload.run_result.visible_results.map(r =>
            `Test ${r.id} (Visible): ${r.passed ? 'PASSED ✅' : 'FAILED ❌'}\nInput: ${JSON.stringify(r.input)}\nExpected: ${JSON.stringify(r.expected)}\nGot: ${JSON.stringify(r.output)}`
          ).join('\n\n');

          if (payload.run_result.hidden_summary) {
            realTestOutput += `\n\nHidden Tests: ${payload.run_result.hidden_summary.passed} / ${payload.run_result.hidden_summary.total} Passed`;
          }
          realTestOutput += "\n\n--------------------------------------------------\n\n";
        } else if (payload?.run_result?.output) {
          realTestOutput = `Output:\n${payload.run_result.output}\n\n--------------------------------------------------\n\n`;
        } else {
          realTestOutput = `No output\n\n--------------------------------------------------\n\n`;
        }
        passedOutputStr += realTestOutput;

        const isNativeDisabled = payload?.run_result?.runtime_error?.includes("Native code execution is disabled")
        if (isNativeDisabled) {
          setCodeOutputState("Native runner is unavailable. Getting AI feedback on your solution instead...")

          const aiPayload = await api.post(`/coding-round/checkpoint`, {
            interview_id: iid,
            code: codeAnswer,
            language: selectedLanguage,
            explanation: transcriptionText
          }).then(r => r.data)

          const fb = aiPayload.feedback
          if (fb && typeof fb === 'object') {
            let formattedFeedback = "AI Code Evaluation Feedback:\n\n"
            if (fb.coach_message) {
              formattedFeedback += `Coach Message:\n${fb.coach_message}\n\n`
            }
            if (fb.strengths && fb.strengths.length > 0) {
              formattedFeedback += `Strengths:\n${fb.strengths.map(s => `• ${s}`).join('\n')}\n\n`
            }
            if (fb.risks && fb.risks.length > 0) {
              formattedFeedback += `Risks/Concerns:\n${fb.risks.map(r => `• ${r}`).join('\n')}\n\n`
            }
            if (fb.next_steps && fb.next_steps.length > 0) {
              formattedFeedback += `Next Steps:\n${fb.next_steps.map(n => `• ${n}`).join('\n')}\n\n`
            }
            if (fb.scorecard) {
              formattedFeedback += `Scorecard:\n`
              formattedFeedback += `• Problem Understanding: ${fb.scorecard.problem_understanding ?? '--'}/100\n`
              formattedFeedback += `• Implementation: ${fb.scorecard.implementation ?? '--'}/100\n`
              formattedFeedback += `• Communication: ${fb.scorecard.communication ?? '--'}/100\n`
              formattedFeedback += `• Overall: ${fb.scorecard.overall ?? '--'}/100\n`
            }

            if (errorText) {
              setCodeOutputState(`Code Execution Result:\n❌ Some Tests Failed / Execution Error\n\nError:\n${errorText}\n\n--------------------------------------------------\n\n${formattedFeedback}`)
            } else {
              setCodeOutputState(passedOutputStr + formattedFeedback)
            }
          } else {
            if (errorText) {
              setCodeOutputState(`Code Execution Result:\n❌ Some Tests Failed / Execution Error\n\nError:\n${errorText}\n\n--------------------------------------------------\n\nAI Code Evaluation Feedback:\n\n${fb || 'No feedback details returned.'}`)
            } else {
              setCodeOutputState(passedOutputStr + `AI Code Evaluation Feedback:\n\n${fb || 'No feedback details returned.'}`)
            }
          }
          let simulatedConsoleOutput = `Current Output:\n${userStdout || ''}`
          if (errorText) {
            simulatedConsoleOutput += `\n\nError:\n${errorText}`
          }
          setConsoleOutput(simulatedConsoleOutput)
          return
        }

        const res = payload.run_result
        if (res?.compiler_error) {
          errorText = res.compiler_error
        } else if (res?.runtime_error) {
          errorText = res.runtime_error
        }

        setCodeOutputState(passedOutputStr.replace("\n\n--------------------------------------------------\n\n", ""))

        let simulatedConsoleOutput = `Current Output:\n${userStdout || res?.output || ''}`
        if (errorText) {
          simulatedConsoleOutput += `\n\nError:\n${errorText}`
        }
        setConsoleOutput(simulatedConsoleOutput)
      } catch (e) {
        errorText = e.message || "Network request failed."
        setCodeOutputState(`Code Execution Result:\n❌ Execution Failed\n\nError:\n${errorText}`)
        let simulatedConsoleOutput = `Current Output:\n${userStdout || ''}`
        if (errorText) {
          simulatedConsoleOutput += `\n\nError:\n${errorText}`
        }
        setConsoleOutput(simulatedConsoleOutput)
      } finally {
        setCompiling(false)
      }
    }

    const aiFeedbackRemaining = Math.max(0, 2 - aiFeedbackCount);

    const handleGetAIFeedback = async () => {
      if (aiFeedbackRemaining <= 0) {
        setLimitExceededToast(true);
        setTimeout(() => setLimitExceededToast(false), 5000);
        return;
      }

      if (gettingAIFeedback) return;

      if (!codeAnswer || codeAnswer.trim().length < 5) {
        alert("Please write your code solution first before requesting AI feedback.");
        return;
      }

      setGettingAIFeedback(true);
      const iid = interviewId || sessionDetail?.interview_id || sessionId;

      try {
        const res = await api.post('/coding-round/checkpoint', {
          interview_id: iid,
          code: codeAnswer,
          language: selectedLanguage,
          explanation: transcriptionText || ""
        });

        const data = res.data;
        const fb = data?.feedback;
        const newCount = data?.ai_feedback_count ?? (aiFeedbackCount + 1);
        setAiFeedbackCount(newCount);
        setLatestAIFeedback(fb);
        setAiFeedbackModalOpen(true);

        // Also populate Console tab with structured feedback
        let formattedFeedback = `🤖 AI CODE FEEDBACK (Request ${newCount}/2):\n==================================================\n\n`;
        if (fb && typeof fb === 'object') {
          if (fb.coach_message) {
            formattedFeedback += `💬 INTERVIEWER NOTE:\n${fb.coach_message}\n\n`;
          }
          if (fb.strengths && fb.strengths.length > 0) {
            formattedFeedback += `✅ CODE STRENGTHS:\n${fb.strengths.map(s => `• ${s}`).join('\n')}\n\n`;
          }
          if (fb.risks && fb.risks.length > 0) {
            formattedFeedback += `⚠️ POTENTIAL BUGS / RISKS:\n${fb.risks.map(r => `• ${r}`).join('\n')}\n\n`;
          }
          if (fb.next_steps && fb.next_steps.length > 0) {
            formattedFeedback += `💡 SUGGESTED HINTS & NEXT STEPS:\n${fb.next_steps.map(n => `• ${n}`).join('\n')}\n\n`;
          }
          if (fb.scorecard) {
            formattedFeedback += `📊 SCORECARD:\n`;
            formattedFeedback += `• Problem Understanding: ${fb.scorecard.problem_understanding ?? '--'}/100\n`;
            formattedFeedback += `• Implementation: ${fb.scorecard.implementation ?? '--'}/100\n`;
            formattedFeedback += `• Communication: ${fb.scorecard.communication ?? '--'}/100\n`;
            formattedFeedback += `• Overall: ${fb.scorecard.overall ?? '--'}/100\n`;
          }
        } else {
          formattedFeedback += `${fb || 'No feedback details returned.'}\n`;
        }
        setConsoleOutput(formattedFeedback);
        setActiveConsoleTab('console');
      } catch (err) {
        const errMsg = err?.response?.data?.detail || err?.message || "Failed to get AI feedback.";
        if (errMsg.includes("limit is over") || errMsg.includes("2 times")) {
          setAiFeedbackCount(2);
          setLimitExceededToast(true);
          setTimeout(() => setLimitExceededToast(false), 5000);
        } else {
          alert(errMsg);
        }
      } finally {
        setGettingAIFeedback(false);
      }
    };

    const handleSubmitCodingAndInterview = async () => {
      const iid = interviewId || sessionDetail?.interview_id || sessionId
      // Immediately switch to submitting UI state so the candidate sees instant feedback!
      setUploadingText?.("Submitting your results...")
      setUploadPercentage?.(15)
      try {
        await api.post(`/coding-round/submit`, {
          interview_id: iid,
          code: codeAnswer,
          explanation: codeAnswer,
          language: selectedLanguage
        }, { timeout: 8000 })
      } catch (e) {
        console.error("Failed to submit coding answer:", e)
      }
      // Always submit the interview once the coding round is done.
      handleSubmitInterview(false)
    }

    return (
      <div id="codingRoundSection" className="coding-round-shell" style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', padding: '16px', boxSizing: 'border-box', overflow: 'hidden' }}>
        <div className="coding-round-header" style={{ marginBottom: '12px', flexShrink: 0 }}>
          <div>
            <p className="coding-round-kicker">Round 2</p>
            <h2>Live Coding Task</h2>
            <p>Round 2 has {Math.floor(globalCountdown / 60).toString().padStart(2, '0')}:{(globalCountdown % 60).toString().padStart(2, '0')} remaining. Explain your logic to the AI while you code.</p>
          </div>
          <div className="coding-round-actions" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px' }}>
              <button
                className="ip-btn-prev"
                onClick={handleGetAIFeedback}
                disabled={gettingAIFeedback}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: aiFeedbackRemaining <= 0 ? '#f8fafc' : '#ffffff',
                  borderColor: aiFeedbackRemaining <= 0 ? '#e2e8f0' : '#818cf8',
                  color: aiFeedbackRemaining <= 0 ? '#94a3b8' : '#4f46e5',
                  boxShadow: aiFeedbackRemaining <= 0 ? 'none' : '0 1px 3px rgba(99, 102, 241, 0.15)',
                  cursor: aiFeedbackRemaining <= 0 ? 'not-allowed' : 'pointer'
                }}
              >
                {gettingAIFeedback ? (
                  <>
                    <span className="inline-block w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                    <span>Analyzing Code...</span>
                  </>
                ) : (
                  <>
                    <Sparkles style={{ width: '15px', height: '15px', color: aiFeedbackRemaining <= 0 ? '#94a3b8' : '#6366f1' }} />
                    <span>Get AI Feedback ({aiFeedbackRemaining}/2 left)</span>
                  </>
                )}
              </button>
              <span style={{ fontSize: '11px', color: aiFeedbackRemaining <= 0 ? '#ef4444' : '#64748b', fontWeight: '500' }}>
                {aiFeedbackRemaining <= 0 ? "⚠️ Your limit is over (0/2 left)" : "Only 2 times you can get the feedback"}
              </span>
            </div>
            <button className="ip-btn-next" onClick={handleSubmitCodingAndInterview}>Submit Code</button>
          </div>
        </div>

        <div className="coding-round-grid" style={{ flexGrow: 1, display: 'grid', gridTemplateColumns: 'minmax(360px, 0.95fr) minmax(520px, 1.25fr)', gap: '16px', minHeight: '0', overflow: 'hidden' }}>
          <div className="coding-problem-card" style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
            <div className="coding-problem-topbar" style={{ flexShrink: 0 }}>
              <div className="coding-problem-tabs">
                <span className="coding-tab-pill active" style={{ background: '#fff', border: '1px solid #e2e8f0', color: '#4b5563' }}>Description</span>
                <span className="coding-tab-pill" style={{ color: '#94a3b8' }}>Editorial Disabled</span>
              </div>
              <div className="coding-problem-meta" style={{ display: 'flex', gap: '8px' }}>
                <span className="question-difficulty" style={{ background: '#dcfce7', color: '#166534', padding: '4px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: '600' }}>Easy</span>
                <span className="question-type" style={{ background: '#e0e7ff', color: '#3730a3', padding: '4px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: '600', textTransform: 'uppercase' }}>{selectedLanguage}</span>
              </div>
            </div>
            <div className="coding-problem-scroll" style={{ padding: '24px', flexGrow: 1, overflowY: 'auto', minHeight: '0', paddingBottom: '140px' }}>
              <h3 style={{ fontSize: '22px', fontWeight: '700', color: '#2c3e50', marginBottom: '12px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
                1. {formatCodingValue(codingTask.title) || 'Technical Assessment'}
              </h3>
              <div style={{ height: '1px', backgroundColor: '#eef2f6', margin: '12px 0 20px 0' }}></div>

              {codingTask.description ? (
                <div style={{ color: '#3c4d57', fontSize: '14.5px', lineHeight: '1.6', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
                  <div style={{ marginBottom: '20px', whiteSpace: 'pre-line' }}>
                    {formatCodingValue(codingTask.description)}
                  </div>

                  {codingTask.input_format && (
                    <div style={{ marginBottom: '20px' }}>
                      <h4 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '15px', marginTop: '20px', marginBottom: '8px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Input Format</h4>
                      <p style={{ margin: 0, color: '#3c4d57', fontSize: '14px', lineHeight: '1.6', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>{formatCodingValue(codingTask.input_format)}</p>
                    </div>
                  )}

                  {codingTask.constraints && (Array.isArray(codingTask.constraints) ? codingTask.constraints.length > 0 : true) && (
                    <div style={{ marginBottom: '20px' }}>
                      <h4 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '15px', marginTop: '20px', marginBottom: '8px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Constraints</h4>
                      <ul style={{ margin: 0, paddingLeft: '20px', listStyleType: 'disc', color: '#3c4d57', fontSize: '14.5px', lineHeight: '1.6', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
                        {Array.isArray(codingTask.constraints) ? (
                          codingTask.constraints.map((c, i) => {
                            const constraintText = formatCodingValue(c)
                            return (
                              <li key={i} style={{ marginBottom: '6px', fontStyle: constraintText.includes('<=') || constraintText.includes('≤') ? 'italic' : 'normal' }}>{constraintText}</li>
                            )
                          })
                        ) : (
                          <li style={{ marginBottom: '6px' }}>{formatCodingValue(codingTask.constraints)}</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {codingTask.output_format && (
                    <div style={{ marginBottom: '20px' }}>
                      <h4 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '15px', marginTop: '20px', marginBottom: '8px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Output Format</h4>
                      <p style={{ margin: 0, color: '#3c4d57', fontSize: '14px', lineHeight: '1.6', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>{formatCodingValue(codingTask.output_format)}</p>
                    </div>
                  )}

                  {Array.isArray(codingTask.examples) && codingTask.examples.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginTop: '20px' }}>
                      {codingTask.examples.map((ex, idx) => (
                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                          <div>
                            <h5 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '14px', marginBottom: '8px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Sample Input {idx + 1}</h5>
                            <pre style={{ background: '#f3f7f9', padding: '12px 16px', borderRadius: '4px', fontSize: '13px', color: '#2c3e50', fontFamily: 'Consolas, Monaco, "Andale Mono", monospace', overflowX: 'auto', margin: 0, border: 'none', lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>
                              {formatCodingValue(ex?.input)}
                            </pre>
                          </div>
                          <div>
                            <h5 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '14px', marginBottom: '8px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Sample Output {idx + 1}</h5>
                            <pre style={{ background: '#f3f7f9', padding: '12px 16px', borderRadius: '4px', fontSize: '13px', color: '#2c3e50', fontFamily: 'Consolas, Monaco, "Andale Mono", monospace', overflowX: 'auto', margin: 0, border: 'none', lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>
                              {formatCodingValue(ex?.output)}
                            </pre>
                          </div>
                          {ex?.explanation && (
                            <div style={{ marginBottom: '12px' }}>
                              <h5 style={{ fontWeight: '700', color: '#2c3e50', fontSize: '14px', marginBottom: '4px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>Explanation {idx + 1}</h5>
                              <p style={{ margin: 0, fontSize: '14px', color: '#3c4d57', lineHeight: '1.6', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>{formatCodingValue(ex.explanation)}</p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p style={{ color: '#475569', lineHeight: '1.6', marginBottom: '24px' }}>{formatCodingValue(codingTask.text || codingTask.question)}</p>
              )}

            </div>
          </div>

          <div className="coding-editor-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
            <div className="coding-toolbar" style={{ padding: '12px 16px', display: 'flex', gap: '16px', alignItems: 'center', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', flexShrink: 0 }}>
              <label style={{ fontSize: '13px', color: '#475569', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Language</label>
              <select
                value={selectedLanguage}
                onChange={(e) => {
                  const newLang = e.target.value;
                  codeAnswersRef.current[selectedLanguage] = codeAnswer;
                  setSelectedLanguage(newLang);
                  if (codeAnswersRef.current[newLang] !== undefined) {
                    setCodeAnswer(codeAnswersRef.current[newLang]);
                  } else {
                    const task = codingTask || {};
                    const fn = task.function_name || 'solution';
                    const sig = task.starter_function_signature;
                    const tmpls = {
                      python: sig || task.starter_code || `def ${fn}(*args):\n    # Write your solution here\n    pass`,
                      javascript: `function ${fn}(...args) {\n    // Write your solution here\n    \n}`,
                      java: `public class Solution {\n    public static void ${fn}(String[] args) {\n        // Write your solution here\n    }\n}`,
                      cpp: `#include <iostream>\n#include <vector>\n#include <string>\nusing namespace std;\n\nvoid ${fn}() {\n    // Write your solution here\n}\n\nint main() {\n    ${fn}();\n    return 0;\n}`
                    };
                    setCodeAnswer(tmpls[newLang] || tmpls.python);
                  }
                }}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none', background: '#fff', fontWeight: '600', color: '#0f172a', fontSize: '13px' }}
              >
                <option value="python">Python</option>
                <option value="javascript">JavaScript</option>
                <option value="java">Java</option>
                <option value="cpp">C++</option>
              </select>
              <button className="ip-btn-next" style={{ padding: '8px 20px', marginLeft: 'auto', background: '#10b981', color: '#fff', fontWeight: '700', borderRadius: '8px', border: 'none', cursor: 'pointer' }} onClick={handleRunCode}>Run & Evaluate</button>
            </div>

            <div className="coding-editor-wrap" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minHeight: '400px', overflow: 'hidden', position: 'relative' }}>
              <Suspense fallback={
                <div style={{ height: '400px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '13px', background: '#f8fafc', fontWeight: '500' }}>
                  Loading IDE Editor...
                </div>
              }>
                {activeRightTab === 'code' && (
                  <div style={{ flex: 1, width: '100%', position: 'relative', minHeight: '320px' }}>
                    <MonacoEditor
                      height="400px"
                      loading={
                        <div style={{ height: '400px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '13px', background: '#f8fafc', fontWeight: '500' }}>
                          Loading IDE Editor...
                        </div>
                      }
                      language={selectedLanguage === 'cpp' ? 'cpp' : selectedLanguage === 'java' ? 'java' : selectedLanguage === 'javascript' ? 'javascript' : 'python'}
                      value={codeAnswer}
                      onChange={(val) => setCodeAnswer(val || '')}
                      onMount={(editor, monaco) => {
                        setupMonacoIntelliSense(monaco)
                        try {
                          editor.focus();
                        } catch (e) {}
                      }}
                      theme="vs-light"
                      options={MONACO_EDITOR_OPTIONS}
                    />
                  </div>
                )}
              </Suspense>

              <div className="coding-console-shell" style={{ borderTop: activeRightTab === 'code' ? '1px solid #e2e8f0' : 'none', background: '#f8fafc', display: 'flex', flexDirection: 'column', maxHeight: activeRightTab === 'code' ? '40%' : '100%', minHeight: activeRightTab === 'code' ? '160px' : '0', flexGrow: activeRightTab === 'code' ? 0 : 1 }}>
                <div className="coding-console-tabs" style={{ display: 'flex', gap: '2px', background: '#e2e8f0', padding: '8px 8px 0 8px', flexShrink: 0 }}>
                  <button
                    className={`coding-console-tab ${activeConsoleTab === 'results' ? 'active' : ''}`}
                    onClick={() => setActiveConsoleTab('results')}
                    style={{
                      background: activeConsoleTab === 'results' ? '#fff' : 'transparent',
                      border: 'none',
                      padding: '8px 16px',
                      borderRadius: '8px 8px 0 0',
                      fontWeight: '600',
                      color: activeConsoleTab === 'results' ? '#1e293b' : '#64748b',
                      cursor: 'pointer'
                    }}
                  >
                    Test Results
                  </button>
                  <button
                    className={`coding-console-tab ${activeConsoleTab === 'console' ? 'active' : ''}`}
                    onClick={() => setActiveConsoleTab('console')}
                    style={{
                      background: activeConsoleTab === 'console' ? '#fff' : 'transparent',
                      border: 'none',
                      padding: '8px 16px',
                      borderRadius: '8px 8px 0 0',
                      fontWeight: '600',
                      color: activeConsoleTab === 'console' ? '#1e293b' : '#64748b',
                      cursor: 'pointer'
                    }}
                  >
                    Console
                  </button>
                </div>
                <div className="coding-console-pane active" style={{ padding: '16px', background: '#fff', flexGrow: 1, overflowY: 'auto', minHeight: '0' }}>
                  {activeConsoleTab === 'results' ? (
                    <>
                      {runResultData ? (
                        <div className="flex flex-col w-full h-full text-slate-700 bg-white overflow-hidden rounded border border-slate-200" style={{ minHeight: '300px' }}>
                          {runResultData.status === 'error' && runResultData.runtime_error && (
                            <div className="bg-rose-50 border-b border-rose-200 p-3 text-rose-600 font-mono text-[11px] whitespace-pre-wrap shrink-0">
                              <i className="fas fa-exclamation-triangle mr-2"></i>
                              {runResultData.runtime_error}
                            </div>
                          )}
                          <div className="flex w-full flex-grow overflow-hidden">
                            <div className="w-1/3 border-r border-slate-200 flex flex-col h-full bg-slate-50 overflow-y-auto scrollbar-none">
                              {(() => {
                                const visibleLen = runResultData.visible_results?.length || 0;
                                const hiddenLen = runResultData.hidden_summary?.total || 0;
                                const allCount = visibleLen + hiddenLen;

                                return Array.from({ length: allCount }).map((_, i) => {
                                  const isHidden = i >= visibleLen;
                                  const tc = isHidden ? null : runResultData.visible_results[i];
                                  const passed = isHidden
                                    ? (i - visibleLen < runResultData.hidden_summary.passed)
                                    : tc?.passed;

                                  if (i >= evaluatedCount) {
                                    return (
                                      <div key={i} className="px-4 py-3 flex items-center gap-2 border-b border-slate-200 text-[11px] font-bold text-slate-500 bg-slate-50">
                                        <i className="fas fa-spinner fa-spin text-slate-400 w-4 text-center" /> Test case {i} {isHidden && <i className="fas fa-lock ml-1 text-slate-400" />}
                                      </div>
                                    );
                                  }

                                  return (
                                    <button
                                      key={i}
                                      onClick={() => setSelectedTestCase(i)}
                                      className={`w-full px-4 py-3 flex items-center gap-2 border-b border-slate-200 text-[11px] font-bold text-left transition-colors ${selectedTestCase === i ? 'bg-indigo-50 text-indigo-600' : 'bg-white hover:bg-slate-50 text-slate-600'}`}
                                    >
                                      <i className={`fas ${passed ? 'fa-check text-emerald-500' : 'fa-times text-rose-500'} text-[13px] w-4 text-center`} />
                                      Test case {i} {isHidden && <i className="fas fa-lock ml-1 text-slate-400" />}
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                            <div className="w-2/3 h-full overflow-y-auto p-4 scrollbar-none bg-white">
                              {(() => {
                                if (selectedTestCase >= evaluatedCount) {
                                  return <div className="text-slate-500 text-sm italic flex items-center gap-2"><i className="fas fa-spinner fa-spin" /> Evaluating...</div>;
                                }

                                const visibleLen = runResultData.visible_results?.length || 0;
                                const isHidden = selectedTestCase >= visibleLen;

                                if (isHidden) {
                                  const passed = (selectedTestCase - visibleLen) < runResultData.hidden_summary?.passed;
                                  return (
                                    <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-4">
                                      <i className="fas fa-lock text-4xl opacity-30" />
                                      <h3 className="text-lg font-bold text-slate-700">Hidden Test Case</h3>
                                      <p className="text-xs max-w-sm text-center opacity-80 leading-relaxed">Use print or log statements to debug why your hidden test cases are failing.</p>
                                      <div className={`mt-2 px-3 py-1.5 rounded text-xs font-bold border ${passed ? 'bg-emerald-50 border-emerald-200 text-emerald-600' : 'bg-rose-50 border-rose-200 text-rose-600'}`}>
                                        Status: {passed ? 'Passed' : 'Failed'}
                                      </div>
                                    </div>
                                  );
                                }

                                const tc = runResultData.visible_results?.[selectedTestCase];
                                if (!tc) return null;

                                return (
                                  <div className="space-y-4 text-xs">
                                    <div className="font-bold text-lg mb-2 flex items-center gap-2">
                                      {tc.passed ? <span className="text-emerald-600">Accepted</span> : <span className="text-rose-600">Wrong Answer</span>}
                                    </div>
                                    <div>
                                      <div className="text-slate-500 mb-1 font-semibold uppercase tracking-wider text-[10px]">Input</div>
                                      <div className="bg-slate-50 border border-slate-100 rounded p-2.5 font-mono text-slate-700 break-all">{JSON.stringify(tc.input)}</div>
                                    </div>
                                    <div>
                                      <div className="text-slate-500 mb-1 font-semibold uppercase tracking-wider text-[10px]">Expected Output</div>
                                      <div className="bg-slate-50 border border-slate-100 rounded p-2.5 font-mono text-slate-700 break-all">{JSON.stringify(tc.expected)}</div>
                                    </div>
                                    <div>
                                      <div className="text-slate-500 mb-1 font-semibold uppercase tracking-wider text-[10px]">Your Output</div>
                                      <div className="bg-slate-50 border border-slate-100 rounded p-2.5 font-mono text-slate-700 break-all">{JSON.stringify(tc.output)}</div>
                                    </div>
                                    {runResultData.output && (
                                      <div>
                                        <div className="text-slate-500 mb-1 font-semibold uppercase tracking-wider text-[10px]">Stdout</div>
                                        <div className="bg-slate-50 border border-slate-100 rounded p-2.5 font-mono text-slate-600 whitespace-pre-wrap">{runResultData.output}</div>
                                      </div>
                                    )}
                                    {runResultData.runtime_error && (
                                      <div>
                                        <div className="text-rose-500 mb-1 font-semibold uppercase tracking-wider text-[10px]">Runtime Error</div>
                                        <div className="bg-rose-50 border border-rose-100 rounded p-2.5 font-mono text-rose-600 whitespace-pre-wrap">{runResultData.runtime_error}</div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <pre style={{ margin: 0, fontSize: '12px', fontFamily: 'monospace', color: '#334155', whiteSpace: 'pre-wrap' }}>
                            {codeOutput || "Run the code to see compiler errors, runtime errors, or pass/fail updates."}
                          </pre>
                          <div style={{ marginTop: '12px', fontSize: '11px', color: '#6366f1', fontStyle: 'italic', fontWeight: 500 }}>
                            💡 Test results are evaluated by AI in this environment.
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <pre style={{ margin: 0, fontSize: '12px', fontFamily: 'monospace', color: '#334155', whiteSpace: 'pre-wrap' }}>
                        {consoleOutput || "Console output will display here after execution."}
                      </pre>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Limit Exceeded Toast Alert */}
        {limitExceededToast && (
          <div style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 99999,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '10px',
            padding: '14px 20px',
            boxShadow: '0 10px 25px -5px rgba(239, 68, 68, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            maxWidth: '420px',
            animation: 'fadeIn 0.3s ease-in-out'
          }}>
            <AlertTriangle style={{ width: '22px', height: '22px', color: '#dc2626', flexShrink: 0 }} />
            <div>
              <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: '700', color: '#991b1b' }}>Your limit is over</h4>
              <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#b91c1c' }}>
                You can only get AI feedback 2 times during the coding assessment. You have reached your limit.
              </p>
            </div>
            <button 
              onClick={() => setLimitExceededToast(false)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#991b1b', marginLeft: 'auto', padding: '2px' }}
            >
              <X style={{ width: '16px', height: '16px' }} />
            </button>
          </div>
        )}

        {/* Dedicated AI Feedback Modal */}
        {aiFeedbackModalOpen && latestAIFeedback && (
          <div style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '20px'
          }}>
            <div style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '680px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
              border: '1px solid #e2e8f0'
            }}>
              {/* Modal Header */}
              <div style={{
                padding: '18px 24px',
                borderBottom: '1px solid #f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'linear-gradient(to right, #f8fafc, #eff6ff)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: '#e0e7ff',
                    color: '#4f46e5',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <Sparkles style={{ width: '20px', height: '20px' }} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: '#1e293b' }}>
                      AI Code Review & Feedback
                    </h3>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>
                      Used {aiFeedbackCount}/2 AI feedback requests • {aiFeedbackRemaining} left
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setAiFeedbackModalOpen(false)}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#f1f5f9',
                    color: '#64748b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X style={{ width: '18px', height: '18px' }} />
                </button>
              </div>

              {/* Modal Body */}
              <div style={{ padding: '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Coach summary message */}
                {latestAIFeedback.coach_message && (
                  <div style={{
                    background: '#f8fafc',
                    borderLeft: '4px solid #6366f1',
                    borderRadius: '0 8px 8px 0',
                    padding: '14px 16px'
                  }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: '#4f46e5', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                      Interviewer Note
                    </div>
                    <p style={{ margin: 0, fontSize: '13.5px', color: '#334155', lineHeight: '1.6' }}>
                      {latestAIFeedback.coach_message}
                    </p>
                  </div>
                )}

                {/* Strengths */}
                {latestAIFeedback.strengths && latestAIFeedback.strengths.length > 0 && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                      <CheckCircle2 style={{ width: '16px', height: '16px', color: '#16a34a' }} />
                      <span style={{ fontSize: '13.5px', fontWeight: '700', color: '#166534' }}>Code Strengths</span>
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13px', color: '#15803d', lineHeight: '1.5' }}>
                      {latestAIFeedback.strengths.map((s, idx) => (
                        <li key={idx} style={{ marginBottom: '4px' }}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Risks & Bugs */}
                {latestAIFeedback.risks && latestAIFeedback.risks.length > 0 && (
                  <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '10px', padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                      <AlertCircle style={{ width: '16px', height: '16px', color: '#e11d48' }} />
                      <span style={{ fontSize: '13.5px', fontWeight: '700', color: '#9f1239' }}>Potential Bugs & Edge Cases</span>
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13px', color: '#be123c', lineHeight: '1.5' }}>
                      {latestAIFeedback.risks.map((r, idx) => (
                        <li key={idx} style={{ marginBottom: '4px' }}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Next Steps & Hints */}
                {latestAIFeedback.next_steps && latestAIFeedback.next_steps.length > 0 && (
                  <div style={{ background: '#fefce8', border: '1px solid #fef08a', borderRadius: '10px', padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                      <Lightbulb style={{ width: '16px', height: '16px', color: '#ca8a04' }} />
                      <span style={{ fontSize: '13.5px', fontWeight: '700', color: '#854d0e' }}>Recommended Hints & Steps</span>
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13px', color: '#a16207', lineHeight: '1.5' }}>
                      {latestAIFeedback.next_steps.map((n, idx) => (
                        <li key={idx} style={{ marginBottom: '4px' }}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Scorecard */}
                {latestAIFeedback.scorecard && (
                  <div style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '10px', padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                      <Award style={{ width: '16px', height: '16px', color: '#9333ea' }} />
                      <span style={{ fontSize: '13.5px', fontWeight: '700', color: '#6b21a8' }}>Code Scorecard</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                      <div style={{ background: '#ffffff', borderRadius: '8px', padding: '10px', textAlign: 'center', border: '1px solid #f3e8ff' }}>
                        <div style={{ fontSize: '11px', color: '#6b7280', fontWeight: '600' }}>Problem Understanding</div>
                        <div style={{ fontSize: '18px', fontWeight: '800', color: '#7e22ce', marginTop: '2px' }}>
                          {latestAIFeedback.scorecard.problem_understanding ?? '--'}%
                        </div>
                      </div>
                      <div style={{ background: '#ffffff', borderRadius: '8px', padding: '10px', textAlign: 'center', border: '1px solid #f3e8ff' }}>
                        <div style={{ fontSize: '11px', color: '#6b7280', fontWeight: '600' }}>Implementation</div>
                        <div style={{ fontSize: '18px', fontWeight: '800', color: '#7e22ce', marginTop: '2px' }}>
                          {latestAIFeedback.scorecard.implementation ?? '--'}%
                        </div>
                      </div>
                      <div style={{ background: '#ffffff', borderRadius: '8px', padding: '10px', textAlign: 'center', border: '1px solid #f3e8ff' }}>
                        <div style={{ fontSize: '11px', color: '#6b7280', fontWeight: '600' }}>Overall Score</div>
                        <div style={{ fontSize: '18px', fontWeight: '800', color: '#7e22ce', marginTop: '2px' }}>
                          {latestAIFeedback.scorecard.overall ?? '--'}%
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div style={{
                padding: '14px 24px',
                borderTop: '1px solid #f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: '#f8fafc'
              }}>
                <span style={{ fontSize: '12px', color: aiFeedbackRemaining <= 0 ? '#ef4444' : '#64748b', fontWeight: '600' }}>
                  {aiFeedbackRemaining <= 0 ? "⚠️ You have used all 2 feedback requests." : `ℹ️ ${aiFeedbackRemaining} feedback request${aiFeedbackRemaining === 1 ? '' : 's'} remaining.`}
                </span>
                <button
                  onClick={() => setAiFeedbackModalOpen(false)}
                  style={{
                    padding: '8px 20px',
                    background: '#4f46e5',
                    color: '#ffffff',
                    borderRadius: '8px',
                    border: 'none',
                    fontSize: '13px',
                    fontWeight: '600',
                    cursor: 'pointer'
                  }}
                >
                  Got It, Continue Coding
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  const [searchParams] = useSearchParams()
  const sessionId = searchParams.get('session_id') || searchParams.get('session')

  const session = useInterviewSession(sessionId, interviewType, startRoundTwo)

  useEffect(() => {
    const enforceLightMode = () => {
      document.documentElement.classList.remove('dark')
      document.documentElement.setAttribute('data-theme', 'light')
    }
    enforceLightMode()
    const observer = new MutationObserver((mutations) => {
      let shouldRevert = false;
      mutations.forEach(m => {
        if (m.attributeName === 'class' && document.documentElement.classList.contains('dark')) shouldRevert = true;
        if (m.attributeName === 'data-theme' && document.documentElement.getAttribute('data-theme') === 'dark') shouldRevert = true;
      });
      if (shouldRevert) enforceLightMode();
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    return () => observer.disconnect()
  }, [])

  const {
    loading,
    showAllSet,
    error,
    scheduledStart,
    isCompleted,
    isAlreadyCompleted,
    isDisclaimerAccepted,
    agreeChecked,
    setAgreeChecked,
    acceptDisclaimer,
    sessionDetail,
    questions,
    currentQuestionIndex,
    currentQuestion,
    proctoringAlert,
    faceAlertCount,
    noiseAlertCount,
    showNoiseBanner,
    securityMessage,
    modelsFailed,
    fullscreenWarning,
    screenShareWarning,
    screenShareViolations,
    uploadPercentage,
    setUploadPercentage,
    uploadingText,
    setUploadingText,
    skipCountdown,
    showSkipButton,
    transcriptionText,
    interimTranscriptText,
    globalCountdown,
    totalDuration,
    isTimeExpired,
    isRoundTwo,
    showRound2Confirm,
    setShowRound2Confirm,
    aiInsights,
    videoPreviewRef,
    visualizerCanvasRef,
    enableFullscreen,
    restartScreenShare,
    speakAIQuestion,
    showVoiceCloneSetup,
    completeVoiceCloneSetup,
    handleStartRound2Click,
    proceedToRoundTwo,
    handleNextQuestion,
    stopAudio,
    isAiSpeaking,
    handleSubmitInterview,
    canSubmit,
    handleFinishEarly,
    handleSkipUpload,
    isMobileDevice,
    recognitionRef,
    isSpeechRecordingRef,
    isOnline
  } = session

  useEffect(() => {
    return () => {
      stopAudio?.()
    }
  }, [stopAudio])

  useEffect(() => {
    const remoteCount = session?.codingRoundData?.coding_round?.ai_feedback_count;
    if (typeof remoteCount === 'number') {
      setAiFeedbackCount(remoteCount);
    }
  }, [session?.codingRoundData]);

  // ── Voice Cloning Setup State (UI only) ──────────────────────────────────
  const [vcStep, setVcStep] = useState('idle') // 'idle' | 'recording' | 'uploading' | 'done' | 'error'
  const [vcError, setVcError] = useState('')
  const [localVoiceId, setLocalVoiceId] = useState(null)
  const vcMediaRecorderRef = useRef(null)
  const vcChunksRef = useRef([])

  const startVcRecording = async () => {
    setVcStep('recording')
    setVcError('')
    vcChunksRef.current = []
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream, { mimeType: 'audio/webm' })
      vcMediaRecorderRef.current = mr
      mr.ondataavailable = (e) => { if (e.data.size > 0) vcChunksRef.current.push(e.data) }
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        setVcStep('uploading')
        try {
          const blob = new Blob(vcChunksRef.current, { type: 'audio/webm' })
          const fd = new FormData()
          fd.append('audio', blob, 'voice_sample.webm')
          fd.append('voice_name', `Candidate_${sessionId}`)
          const resp = await candidateFetch(`${API_BASE_URL}/voice-clone-instant`, { method: 'POST', body: fd })
          const data = await resp.json()
          if (!resp.ok) throw new Error(data.detail || 'Cloning failed')
          setLocalVoiceId(data.voice_id)
          setVcStep('done')
        } catch (err) {
          setVcError(err.message || 'Voice cloning failed. Default voice will be used.')
          setVcStep('error')
        }
      }
      mr.start()
      setTimeout(() => { if (mr.state === 'recording') mr.stop() }, 10000)
    } catch (err) {
      setVcError('Microphone access denied: ' + err.message)
      setVcStep('error')
    }
  }

  // ── Case Study Prep Mode ──────────────────────────────────────────────
  const [isPrepMode, setIsPrepMode] = useState(false)
  const [prepTimeLeft, setPrepTimeLeft] = useState(0)

  useEffect(() => {
    if (currentQuestion?.type === 'case_study') {
      setIsPrepMode(true)
      setPrepTimeLeft(30)
      // Stop mic if running
      if (recognitionRef?.current) {
        if (isSpeechRecordingRef) isSpeechRecordingRef.current = false
        try { recognitionRef.current.stop() } catch (e) { }
      }
    } else {
      setIsPrepMode(false)
      // Ensure mic is running for non-prep modes
      if (recognitionRef?.current) {
        if (isSpeechRecordingRef) isSpeechRecordingRef.current = true
        try { recognitionRef.current.start() } catch (e) { }
      }
    }
  }, [currentQuestionIndex, currentQuestion?.type, recognitionRef, isSpeechRecordingRef])

  useEffect(() => {
    let timer
    if (isPrepMode && prepTimeLeft > 0) {
      timer = setInterval(() => {
        setPrepTimeLeft(prev => prev - 1)
      }, 1000)
    } else if (isPrepMode && prepTimeLeft === 0) {
      setIsPrepMode(false)
      // Restart mic when prep time finishes
      if (recognitionRef?.current) {
        if (isSpeechRecordingRef) isSpeechRecordingRef.current = true
        try { recognitionRef.current.start() } catch (e) { }
      }
    }
    return () => clearInterval(timer)
  }, [isPrepMode, prepTimeLeft, recognitionRef, isSpeechRecordingRef])

  const stopVcRecording = () => {
    if (vcMediaRecorderRef.current?.state === 'recording') vcMediaRecorderRef.current.stop()
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-screen flex-col gap-4 text-slate-600">
        <RefreshCw className="animate-spin text-primary" size={32} />
        <span>Loading secure candidate interview environment...</span>
      </div>
    )
  }

  if (error) {
    return (
      <AccessDeniedScreen
        error={error}
        scheduledStart={scheduledStart || sessionDetail?.scheduled_start}
        scheduledEnd={sessionDetail?.scheduled_end}
        isExpired={sessionDetail?.is_expired}
      />
    )
  }
  // Render Video uploading progress & "All Set!" screen
  if (showAllSet || uploadingText) {
    return (
      <div className="container">
        <div style={{ marginTop: '3rem', background: '#fff', padding: '5rem 2rem', borderRadius: '20px', boxShadow: '0 10px 40px rgba(0,0,0,0.08)', textAlign: 'center', border: '1px solid #eff6ff' }}>
          <div>
            <h1 style={{ color: '#6366f1', fontSize: '3rem', marginBottom: '0.5rem', fontWeight: '800' }}>🎉 Thank You!</h1>
            <p style={{ fontSize: '1.25rem', color: '#4b5563', marginBottom: '3rem', fontWeight: '500' }}>Your interview has been successfully submitted.</p>
          </div>

          {!showAllSet ? (
            <div style={{ background: '#f8fafc', padding: '2.5rem', borderRadius: '16px', border: '1px dashed #cbd5e1', maxWidth: '500px', margin: '0 auto' }}>
              <div style={{ fontSize: '3rem', marginBottom: '1.5rem', animation: 'spin 2s linear infinite' }}>⏳</div>
              <h3 style={{ color: '#1e293b', marginBottom: '0.75rem', fontSize: '1.5rem', fontWeight: 'bold' }}>Saving Your Recording</h3>
              <p style={{ fontSize: '1rem', color: '#64748b', marginBottom: '1.5rem' }}>
                We are uploading your video interview. Time depends on your connection speed and interview length.
              </p>
              <div style={{ background: '#fee2e2', color: '#dc2626', padding: '12px', borderRadius: '8px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                ⚠️ PLEASE DO NOT CLOSE THIS TAB
              </div>
              <div style={{ marginTop: '1.5rem', width: '100%', height: '10px', background: '#e2e8f0', borderRadius: '5px', overflow: 'hidden', position: 'relative' }}>
                <div style={{ width: `${uploadPercentage}%`, height: '100%', background: '#6366f1', transition: 'width 0.3s ease' }}></div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem' }}>
                <div style={{ fontSize: '0.85rem', color: '#6366f1', fontWeight: '700' }}>{uploadingText || 'Preparing video file...'}</div>
                <div style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: '600' }}>Est: 1-2 mins</div>
              </div>

              {showSkipButton && (
                <div style={{ marginTop: '1.5rem', fontSize: '0.8rem', color: '#64748b', borderTop: '1px solid #f1f5f9', paddingTop: '1rem' }}>
                  Taking too long? <a href="#" onClick={(e) => { e.preventDefault(); if (skipCountdown <= 0) handleSkipUpload(); }} style={{ color: skipCountdown <= 0 ? '#6366f1' : '#94a3b8', textDecoration: skipCountdown <= 0 ? 'underline' : 'none', fontWeight: '600', cursor: skipCountdown <= 0 ? 'pointer' : 'not-allowed' }}>Finish & Exit anyway</a>
                  {skipCountdown > 0 && <span style={{ color: '#94a3b8' }}> (available in <span>{skipCountdown}</span>s)</span>}
                  <div style={{ fontSize: '0.75rem', marginTop: '4px', color: '#94a3b8' }}>(Your interview responses are already safely submitted)</div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ background: '#f0fdf4', padding: '3rem 2rem', borderRadius: '16px', border: '1px dashed #bbf7d0', maxWidth: '500px', margin: '0 auto' }}>
              <div style={{ background: '#22c55e', width: '60px', height: '60px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem auto' }}>
                <svg style={{ width: '30px', height: '30px', color: '#fff' }} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path></svg>
              </div>
              <h2 style={{ color: '#166534', marginBottom: '1rem', fontSize: '2rem', fontWeight: 'bold' }}>All Set!</h2>
              <p style={{ fontSize: '1.1rem', color: '#15803d', marginBottom: '2rem', lineHeight: '1.6' }}>Your recording has been safe-stored. You may now safely close this window or exit the browser.</p>
              <button onClick={() => {
                if (document.fullscreenElement) {
                  document.exitFullscreen().catch(err => console.log(err))
                }
                window.close();
                setTimeout(() => { window.location.href = 'https://www.google.com'; }, 300);
              }} style={{ background: '#1e293b', color: 'white', padding: '12px 32px', borderRadius: '9999px', fontSize: '1.1rem', fontWeight: '600', border: 'none', cursor: 'pointer', boxShadow: '0 4px 10px rgba(0,0,0,0.1)' }}>
                Exit Now
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }
  if (isCompleted) {
    return (
      <div className="flex justify-center items-center h-screen flex-col p-6 text-center">
        <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mb-6">
          <svg className="w-8 h-8 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-3xl font-bold text-slate-900 tracking-tight mb-2">
          {isAlreadyCompleted ? 'Interview Already Completed' : 'Interview Completed'}
        </h2>
        <p className="text-slate-600 mt-2 max-w-md text-base">
          {isAlreadyCompleted
            ? 'Thank you for your time. Your interview session has already been completed and submitted successfully.'
            : 'Thank you for your time. Your interview session has been completed and submitted successfully.'}
        </p>
        <p className="text-slate-500 mt-4 text-sm">
          Please contact the recruiter or HR via email for any further updates or questions.
        </p>
      </div>
    )
  }
  // Render Disclaimer Page first
  if (!isDisclaimerAccepted) {
    return (
      <div className="max-w-2xl mx-auto my-16 px-6">
        <div className="bg-white/90 backdrop-blur-md border border-slate-200 rounded-3xl p-6 shadow-[0_18px_45px_rgba(15,23,42,0.12)] flex flex-col gap-6">
          <div className="text-center">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Secure Interview Environment</h2>
            <p className="text-slate-500 text-sm mt-1">Acme Proctoring Portal — {sessionDetail?.interview_title}</p>
          </div>
          <div className="flex flex-col gap-3.5 bg-slate-50 p-5 rounded-2xl border border-slate-200 text-sm">
            <strong className="text-warning block">⚠️ Security Guidelines & Integrity Checks:</strong>
            <ul className="pl-5 flex flex-col gap-2 text-slate-600 list-disc">
              <li>Entire screen share and webcam streams will be recorded continuously.</li>
              <li>Leaving full-screen or switching tabs will flag alerts in the system.</li>
              <li>AI face detection checks eye contact and flags cell phone usage.</li>
              <li>Please complete the assessment individually in a quiet room.</li>
            </ul>
          </div>
          <div className="flex gap-2.5 items-center">
            <input
              type="checkbox"
              id="agree"
              checked={agreeChecked}
              onChange={(e) => setAgreeChecked(e.target.checked)}
              className="w-4 h-4 cursor-pointer"
            />
            <label htmlFor="agree" className="cursor-pointer font-semibold text-sm text-slate-900 select-none">I agree to follow the proctoring guidelines above.</label>
          </div>
          <button
            onClick={acceptDisclaimer}
            disabled={!agreeChecked}
            className="w-full py-3.5 rounded-full font-semibold text-sm bg-primary hover:bg-primary-hover text-white transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer border-none shadow-[0_4px_14px_rgba(99,102,241,0.15)]"
          >
            I Understand & Start Interview
          </button>
        </div>
        {/* Device Check Modal */}
        {session.showDeviceCheck && (
          <DeviceCheckModal
            onSuccess={() => {
              session.setShowDeviceCheck(false);
              session.promptScreenShare();
            }}
            onCancel={() => session.setShowDeviceCheck(false)}
          />
        )}
      </div>
    )
  }
  // ── Voice Clone Setup Screen ──────────────────────────────────────────────
  if (showVoiceCloneSetup) return (
    <div style={{ minHeight: '100vh', background: '#0a0f1e', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'white', padding: '24px', fontFamily: "'Inter',sans-serif" }}>
      <style>{`
        @keyframes vcWave{0%,100%{transform:scaleY(.4)}50%{transform:scaleY(1)}}
        .vc-bar{animation:vcWave 0.9s ease-in-out infinite;transform-origin:bottom;background:linear-gradient(to top,#7c3aed,#a78bfa);width:5px;border-radius:99px;height:32px;}
      `}</style>
      <div style={{ maxWidth: '520px', width: '100%', textAlign: 'center' }}>
        <div style={{ width: '64px', height: '64px', borderRadius: '16px', background: 'linear-gradient(135deg,#7c3aed,#6366f1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', boxShadow: '0 0 40px rgba(139,92,246,0.4)' }}>
          <i className="fas fa-waveform-lines" style={{ fontSize: '28px' }} />
        </div>
        <h1 style={{ fontSize: '28px', fontWeight: '900', marginBottom: '8px' }}>Voice Cloning Setup</h1>
        <p style={{ color: '#94a3b8', marginBottom: '32px', fontSize: '15px' }}>Read the sentence below aloud so we can clone your voice for the AI interviewer.</p>
        <div style={{ background: '#0d1117', border: '1px solid rgba(139,92,246,0.3)', borderRadius: '16px', padding: '24px', marginBottom: '28px' }}>
          <p style={{ fontSize: '11px', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '2px', color: '#a78bfa', marginBottom: '12px' }}>Read this clearly:</p>
          <p style={{ color: 'white', fontSize: '18px', fontWeight: '600', lineHeight: '1.6', fontStyle: 'italic' }}>"The quick brown fox jumps over the lazy dog. Please read this sentence clearly."</p>
        </div>
        {vcStep === 'recording' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', marginBottom: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '40px' }}>
              {Array.from({ length: 9 }).map((_, i) => <div key={i} className="vc-bar" style={{ animationDelay: `${i * 0.1}s` }} />)}
            </div>
            <p style={{ color: '#c4b5fd', fontSize: '14px', fontWeight: '600' }}>🔴 Recording... speak now</p>
            <button onClick={stopVcRecording} style={{ padding: '10px 24px', background: '#dc2626', color: 'white', borderRadius: '8px', border: 'none', cursor: 'pointer', fontWeight: '700', fontSize: '14px' }}>
              ⏹ Stop Recording
            </button>
          </div>
        )}
        {vcStep === 'uploading' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '50%', border: '4px solid rgba(139,92,246,0.3)', borderTop: '4px solid #7c3aed', animation: 'spin 0.8s linear infinite' }} />
            <p style={{ color: '#a78bfa', fontSize: '14px' }}>Cloning your voice with ElevenLabs AI...</p>
          </div>
        )}
        {vcStep === 'done' && (
          <div style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '20px', color: '#34d399' }}>
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>✅</div>
            <p style={{ fontWeight: '700', marginBottom: '4px' }}>Voice Cloned Successfully!</p>
            <p style={{ fontSize: '13px', color: '#6ee7b7' }}>The AI will now speak in your voice during the interview.</p>
          </div>
        )}
        {vcStep === 'error' && (
          <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '20px', color: '#f87171' }}>
            <div style={{ fontSize: '24px', marginBottom: '8px' }}>⚠️</div>
            <p style={{ fontSize: '13px' }}>{vcError || 'An error occurred. The interview will use the default AI voice.'}</p>
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {vcStep === 'idle' && (
            <button onClick={startVcRecording} style={{ padding: '16px', background: 'linear-gradient(90deg,#7c3aed,#6366f1)', color: 'white', borderRadius: '12px', border: 'none', cursor: 'pointer', fontWeight: '700', fontSize: '16px', boxShadow: '0 4px 30px rgba(139,92,246,0.4)' }}>
              🎙️ Start Recording (max 10s)
            </button>
          )}
          {(vcStep === 'done' || vcStep === 'error') && (
            <button onClick={() => completeVoiceCloneSetup(localVoiceId)} style={{ padding: '16px', background: 'linear-gradient(90deg,#10b981,#059669)', color: 'white', borderRadius: '12px', border: 'none', cursor: 'pointer', fontWeight: '700', fontSize: '16px', boxShadow: '0 4px 30px rgba(16,185,129,0.4)' }}>
              Continue to Interview →
            </button>
          )}
          {vcStep === 'idle' && (
            <button onClick={() => completeVoiceCloneSetup(null)} style={{ padding: '12px', background: 'rgba(255,255,255,0.05)', color: '#94a3b8', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer', fontSize: '14px' }}>
              Skip — use default AI voice
            </button>
          )}
        </div>
      </div>
    </div>
  )

  const currentQuestionText = currentQuestion?.text || currentQuestion?.question || currentQuestion?.prompt || ''

  const displayQuestionNum = currentQuestion?.caseStudyIndex !== undefined
    ? currentQuestion.caseStudyIndex + 1
    : currentQuestionIndex + 1

  const totalDisplayQuestions = currentQuestion?.type === 'case_study'
    ? questions.filter(q => q.type === 'case_study').length
    : questions.filter(q => q.type !== 'case_study').length

  return (
    <div className={currentQuestion?.type === 'coding' ? "w-screen h-screen p-0 m-0 max-w-none overflow-hidden flex flex-col" : "min-h-screen bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-slate-50 via-white to-indigo-50/40 text-slate-900 overflow-hidden flex flex-col relative"}>
      {/* Phase 3: Offline warning banner */}
      {!isOnline && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100000, background: '#b45309', color: '#fff', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontSize: '14px', fontWeight: '600', boxShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
          <span>⚠️</span>
          <span>You are offline. Reconnecting... Your answers will be saved when connection is restored.</span>
        </div>
      )}

      {/* ── Proctoring Alert Pills (portal-mounted, never overlaps page content) ── */}
      <ProctoringAlerts
        faceAlertCount={faceAlertCount}
        noiseAlertCount={noiseAlertCount}
        showNoiseBanner={showNoiseBanner}
        securityMessage={securityMessage}
        proctoringAlert={proctoringAlert}
        modelsFailed={modelsFailed}
      />

      {fullscreenWarning && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[99998] flex items-center justify-center p-4">
          <div className="bg-[#161c2d] border border-white/10 rounded-2xl shadow-2xl p-6 max-w-md w-full flex flex-col items-center gap-4 text-center animate-in fade-in zoom-in duration-200">
            <div className="w-14 h-14 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500">
              <ShieldAlert size={32} className="animate-pulse" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Full Screen Mode Required</h2>
              <p className="text-slate-300 text-sm mt-2 leading-relaxed">
                Full Screen Mode is REQUIRED to take this interview. Exiting fullscreen compromises proctoring validation.
              </p>
            </div>
            <div className="flex gap-3 w-full mt-2">
              <button
                onClick={enableFullscreen}
                className="flex-1 py-2.5 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm transition-colors cursor-pointer border-none outline-none"
              >
                Enable Full Screen
              </button>
              <button
                onClick={() => handleSubmitInterview(true)}
                className="py-2.5 px-4 rounded-full bg-transparent hover:bg-red-500/10 text-red-400 font-semibold text-sm border border-red-500/30 transition-colors cursor-pointer outline-none"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {screenShareWarning && screenShareViolations < 3 && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[99998] flex items-center justify-center p-4">
          <div className="bg-[#161c2d] border border-white/10 rounded-2xl shadow-2xl p-6 max-w-md w-full flex flex-col items-center gap-4 text-center animate-in fade-in zoom-in duration-200">
            <div className="w-14 h-14 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500">
              <ShieldAlert size={32} className="animate-pulse" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Screen Sharing Stopped</h2>
              <p className="text-slate-300 text-sm mt-2 leading-relaxed">
                You must share your entire screen to continue the proctored interview.
              </p>
              <div className="mt-3 inline-block px-3 py-1 rounded-full bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold">
                Violation {screenShareViolations} of 3
              </div>
            </div>
            <button
              onClick={restartScreenShare}
              className="w-full py-2.5 px-6 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm transition-colors cursor-pointer border-none outline-none shadow-lg shadow-indigo-600/30 mt-2"
            >
              Restart Screen Share
            </button>
          </div>
        </div>
      )}

      {currentQuestion?.type === 'coding' ? (
        renderRoundTwoUI ? renderRoundTwoUI({ ...session, sessionId }) : null
      ) : (
        <div id="interviewSection" className="grid grid-cols-1 md:grid-cols-[320px_1fr] lg:grid-cols-[360px_1fr] gap-8 flex-1 min-h-0 overflow-hidden p-6 z-10">
          <svg width="0" height="0" style={{ position: 'absolute' }}>
            <defs>
              <linearGradient id="timerGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#8b5cf6" />
              </linearGradient>
            </defs>
          </svg>

          <div className="ip-left flex flex-col gap-4 h-full overflow-y-auto pr-1 scrollbar-none">
            {/* AI Analyzing Status Card */}
            <div className="bg-white/60 backdrop-blur-2xl border border-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] rounded-2xl p-5 flex items-center gap-4 transition-all duration-300 hover:shadow-lg hover:border-indigo-50">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center shrink-0 shadow-sm animate-pulse">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M6 20v-2a6 6 0 0 1 12 0v2" />
                </svg>
              </div>
              <div className="flex-1">
                <h4 className="m-0 text-sm font-bold text-slate-800">AI Analyzing</h4>
                <p className="m-0 text-[11px] text-slate-500 font-medium">AI is Reading the Question...</p>
              </div>
              <div className="flex items-end gap-0.5 h-6 shrink-0">
                <span className="w-1 bg-emerald-500 rounded-full h-2 animate-[audioBar_0.8s_ease-in-out_infinite_alternate]"></span>
                <span className="w-1 bg-emerald-500 rounded-full h-4 animate-[audioBar_0.8s_ease-in-out_infinite_alternate_0.15s]"></span>
                <span className="w-1 bg-emerald-500 rounded-full h-3 animate-[audioBar_0.8s_ease-in-out_infinite_alternate_0.3s]"></span>
                <span className="w-1 bg-emerald-500 rounded-full h-5 animate-[audioBar_0.8s_ease-in-out_infinite_alternate_0.1s]"></span>
              </div>
            </div>

            {/* Timer Card */}
            <div className="bg-white/60 backdrop-blur-2xl border border-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] rounded-[24px] p-6 flex flex-col items-center gap-4 transition-all duration-300 hover:shadow-lg">
              <div className="relative w-28 h-28">
                <svg className="-rotate-90 w-28 h-28" viewBox="0 0 110 110">
                  <circle className="fill-none stroke-slate-100 stroke-[8px]" cx="55" cy="55" r="47" />
                  <circle className="fill-none stroke-[8px] stroke-[url(#timerGradient)] [stroke-linecap:round] [stroke-dasharray:295.3] [stroke-dashoffset:0] transition-[stroke-dashoffset] duration-1000 ease-linear" cx="55" cy="55" r="47" />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-extrabold text-slate-800 font-mono leading-none">
                    {Math.floor(globalCountdown / 60).toString().padStart(2, '0')}:{(globalCountdown % 60).toString().padStart(2, '0')}
                  </span>
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-1">Remaining</span>
                </div>
              </div>

              {!isRoundTwo && sessionDetail?.interview_type !== 'Normal' && (
                <button
                  onClick={() => {
                    stopAudio?.()
                    handleStartRound2Click()
                  }}
                  className="w-full py-3 px-4 rounded-xl font-bold text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-all cursor-pointer border-none shadow-md flex items-center justify-center gap-2 hover:-translate-y-0.5"
                >
                  🚀 Start Round 2 &rarr;
                </button>
              )}

              <button
                className="w-full py-3 px-4 rounded-xl font-bold text-xs transition-all border-none shadow-md flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white cursor-pointer hover:-translate-y-0.5"
                onClick={(e) => handleFinishEarly(e)}
                title="Finish Interview"
              >
                ⏹ Finish Interview
              </button>
            </div>

            {/* AI insights Card */}
            <div className="bg-white/60 backdrop-blur-2xl border border-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] rounded-[24px] p-6 transition-all duration-300 hover:shadow-lg">
              <h4 className="m-0 mb-4 text-[13px] font-bold text-slate-800 tracking-wide uppercase">AI Live Evaluation</h4>

              <div className="mb-4">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] font-extrabold text-slate-500 tracking-wider">CLARITY & COMMUNICATION</span>
                  <span className="text-xs font-bold text-emerald-500">{aiInsights.clarity}%</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-1000" style={{ width: `${aiInsights.clarity}%` }}></div>
                </div>
              </div>

              <div className="mb-4">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] font-extrabold text-slate-500 tracking-wider">
                    {sessionDetail?.interview_type === 'Non-Technical' || sessionDetail?.interview_type === 'Normal'
                      ? 'STRUCTURED THINKING'
                      : 'TECHNICAL DEPTH'}
                  </span>
                  <span className="text-xs font-bold text-indigo-500">{aiInsights.technicalDepth}%</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-1000" style={{ width: `${aiInsights.technicalDepth}%` }}></div>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] font-extrabold text-slate-500 tracking-wider">
                    {sessionDetail?.interview_type === 'Non-Technical' || sessionDetail?.interview_type === 'Normal'
                      ? 'CASE RESOLUTION'
                      : 'CONFIDENCE'}
                  </span>
                  <span className="text-xs font-bold text-amber-500">{aiInsights.confidence}%</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-amber-500 to-orange-400 rounded-full transition-all duration-1000" style={{ width: `${aiInsights.confidence}%` }}></div>
                </div>
              </div>
            </div>

            {/* Audio canvas visualizer */}
            <div className="bg-white/60 backdrop-blur-2xl border border-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] rounded-[24px] p-6 transition-all duration-300 hover:shadow-lg flex flex-col gap-2">
              <h4 className="m-0 text-[13px] font-bold text-slate-800 tracking-wide uppercase">Voice Monitor</h4>
              <div className="relative w-full h-12 bg-slate-50 border border-slate-200/80 rounded-xl overflow-hidden shadow-inner flex items-center justify-center">
                <canvas ref={visualizerCanvasRef} className="w-full h-full block" />
              </div>
            </div>
          </div>

          <div className="ip-right flex flex-col gap-4 h-full min-h-0">
            {isPrepMode ? (
              <div className="bg-white/70 backdrop-blur-3xl border border-white rounded-[2rem] p-8 shadow-[0_8px_40px_rgb(0,0,0,0.08)] flex flex-col gap-6 h-full min-h-0 overflow-y-auto">
                <div className="flex justify-between items-center pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 text-lg shadow-sm">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477-4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"></path></svg>
                    </div>
                    <h2 className="text-xl font-extrabold text-slate-800 tracking-tight m-0">Case Study Round</h2>
                    <span className="rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold px-3 py-1 ml-2 uppercase tracking-wide border border-indigo-100">
                      {currentQuestion?.skill_tested || 'Scenario Based Question'}
                    </span>
                  </div>
                  <span className="text-slate-500 font-bold text-xs uppercase tracking-wider">
                    Question <span className="text-indigo-600 font-black">{displayQuestionNum}</span> of {totalDisplayQuestions}
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-bold text-indigo-600 uppercase tracking-widest flex items-center gap-2 m-0">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                    Scenario
                  </h3>
                  <div className="text-slate-700 leading-relaxed text-[15px] font-medium bg-slate-50 border-l-4 border-indigo-600 px-5 py-4 rounded-r-xl">
                    {currentQuestion?.scenario || 'No scenario details available.'}
                  </div>
                </div>

                <div className="flex flex-col gap-3">
                  <h3 className="text-sm font-bold text-indigo-600 uppercase tracking-widest flex items-center gap-2 m-0">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"></path></svg>
                    Your Tasks
                  </h3>
                  <div className="flex flex-col gap-3 pl-1">
                    <div className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 shadow-sm mt-0.5">1</span>
                      <span className="text-slate-700 text-[15px] font-semibold">{currentQuestion?.rawQuestion || 'Identify key problems, analyze root causes, and suggest actionable solutions.'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-[#f8f6ff] border border-indigo-100 rounded-2xl p-5 mt-2">
                  <h3 className="text-[13px] font-bold text-indigo-600 flex items-center gap-2 mb-3 m-0 uppercase tracking-wide">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                    Instructions
                  </h3>
                  <ul className="list-disc pl-5 m-0 text-slate-700 text-[14px] leading-relaxed space-y-1.5 font-medium">
                    <li>Take a few minutes to think.</li>
                    <li>Structure your approach before presenting your solution.</li>
                    <li>You can take notes on the right panel.</li>
                    <li>Present your case like you would in a real interview.</li>
                  </ul>
                </div>

                <div className="flex items-center justify-center mt-auto pt-4">
                  <button
                    onClick={() => {
                      setIsPrepMode(false)
                      if (recognitionRef?.current) {
                        if (isSpeechRecordingRef) isSpeechRecordingRef.current = true
                        try { recognitionRef.current.start() } catch (e) { }
                      }
                    }}
                    className="px-8 py-3.5 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700 border-none cursor-pointer transition-all shadow-md flex items-center gap-2"
                  >
                    Start Answering (in {prepTimeLeft}s) <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path></svg>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Question Card */}
                <div className="bg-white/70 backdrop-blur-2xl border border-white rounded-[24px] p-6 md:p-8 shadow-[0_8px_30px_rgb(0,0,0,0.06)] relative overflow-hidden transition-all duration-300 hover:shadow-xl">
                  <div className="text-[11px] text-slate-400 font-extrabold tracking-wider uppercase mb-2">
                    Question <span id="questionNumber" className="text-indigo-600 font-black">{displayQuestionNum}</span> of <span id="totalQuestions">{totalDisplayQuestions}</span>
                  </div>
                  <div className="flex gap-2 justify-end mb-4">
                    <span className="px-3 py-1 rounded-full text-[10px] font-bold tracking-wide uppercase bg-indigo-50 text-indigo-600 border border-indigo-100">
                      {currentQuestion?.category || currentQuestion?.type || 'Case Analysis'}
                    </span>
                    <span className={`px-3 py-1 rounded-full text-[10px] font-bold tracking-wide uppercase border ${String(currentQuestion?.difficulty || 'Easy').toLowerCase() === 'easy'
                        ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                        : String(currentQuestion?.difficulty || 'Easy').toLowerCase() === 'medium'
                          ? 'bg-amber-50 text-amber-600 border-amber-100'
                          : 'bg-red-50 text-red-600 border-red-100'
                      }`}>
                      {currentQuestion?.difficulty || 'Easy'}
                    </span>
                  </div>
                  <div className="flex gap-4 items-start">
                    <div className="w-1.5 bg-indigo-600 self-stretch rounded-full shrink-0 min-h-[60px]" />
                    <p className="flex-1 text-slate-800 text-base md:text-lg font-semibold leading-relaxed m-0">{currentQuestionText || 'Question is loading...'}</p>
                    {!isRoundTwo && currentQuestion?.type !== 'coding' && currentQuestion?.type !== 'case_study' && (
                      <button
                        className="bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-indigo-600 border border-slate-200 hover:border-indigo-100 cursor-pointer p-2.5 rounded-full transition-all duration-200 shrink-0"
                        onClick={() => speakAIQuestion(currentQuestionText)}
                        title="Listen to question"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 5L6 9H2v6h4l5 4V5z"></path>
                          <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                        </svg>
                      </button>
                    )}
                  </div>
                </div>

                {/* Transcript Card */}
                <div className="bg-white/80 backdrop-blur-3xl border border-white rounded-[32px] p-6 md:p-8 shadow-[0_8px_40px_rgb(0,0,0,0.08)] flex flex-col h-[300px] shrink-0 transition-all duration-300 hover:shadow-xl">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-slate-800 tracking-wide uppercase">
                      <span>🎙</span> Live Transcript
                    </div>
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-500 text-[10px] font-bold tracking-wider px-3 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-red-500 rounded-full animate-ping" />
                      RECORDING
                    </div>
                  </div>
                  <div
                    className="bg-slate-50/50 border border-slate-200 p-5 text-[0.95rem] font-medium leading-relaxed text-slate-800 shadow-inner resize-none w-full flex-1 overflow-y-auto transition-all rounded-[24px] custom-scrollbar"
                    tabIndex={-1}
                    aria-live="polite"
                    aria-label="Live transcript"
                    style={{ cursor: 'text', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                  >
                    {transcriptionText || <span style={{ color: '#94a3b8' }}>Your speech will appear here automatically...</span>}
                  </div>
                </div>

                {/* Navigation buttons */}
                <div className="flex gap-3 justify-center items-center mt-2 shrink-0">
                  {currentQuestionIndex === questions.length - 1 ? (
                    !isRoundTwo && sessionDetail?.interview_type !== 'Normal' ? (
                      <button
                        onClick={() => {
                          stopAudio?.()
                          handleStartRound2Click()
                        }}
                        className="px-8 py-3.5 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/40 transition-all duration-200 cursor-pointer border-none flex items-center gap-2"
                      >
                        🚀 Switch to Coding Round (Round 2) &rarr;
                      </button>
                    ) : (
                      <button
                        className="px-8 py-3.5 rounded-xl font-bold text-sm text-white transition-all duration-200 border-none bg-red-500 hover:bg-red-600 shadow-lg shadow-red-500/20 hover:shadow-red-500/30 cursor-pointer"
                        onClick={(e) => handleFinishEarly(e)}
                        title="Finish Interview"
                      >
                        Finish Interview
                      </button>
                    )
                  ) : (
                    <button
                      className="px-8 py-3.5 rounded-xl font-bold text-sm text-white bg-emerald-500 hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/30 transition-all duration-200 cursor-pointer border-none"
                      onClick={() => {
                        stopAudio?.()
                        handleNextQuestion()
                      }}
                    >
                      Next &rarr;
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Camera Preview Widget */}
      {isDisclaimerAccepted && !showAllSet && !loading && (
        <motion.div
          drag
          dragMomentum={false}
          className="fixed bottom-6 right-6 w-56 h-36 rounded-xl overflow-hidden shadow-2xl border-2 border-indigo-600 z-[9999] bg-black transition-colors duration-300 hover:shadow-[0_15px_30px_rgba(99,102,241,0.25)] hover:border-violet-500 cursor-move"
        >
          <video ref={videoPreviewRef} autoPlay muted playsInline id="videoPreview" className="w-full h-full object-cover pointer-events-none" />
          <div className="absolute bottom-3 left-3 bg-red-500 text-white text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm pointer-events-none">
            <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" /> LIVE
          </div>
          {/* Face alert badge on camera widget */}
          {faceAlertCount > 0 && (
            <div className="absolute top-2 left-2 bg-red-600/90 text-white text-[9px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 pointer-events-none">
              👁️ {faceAlertCount}/20
            </div>
          )}
          {proctoringAlert && (
            <div className="absolute inset-0 bg-black/85 text-red-500 flex flex-col items-center justify-center p-3 text-center z-10 pointer-events-none">
              <span className="text-xl mb-1 animate-bounce">⚠️</span>
              <div className="text-[10px] font-bold leading-tight">{proctoringAlert}</div>
            </div>
          )}
        </motion.div>
      )}

      {showRound2Confirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[99999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 transform transition-all text-left">
            <div className="flex items-center gap-3 text-amber-500 mb-4">
              <span className="text-3xl">⚠️</span>
              <h3 className="text-lg font-bold text-slate-950 m-0">Switch to Round 2?</h3>
            </div>
            <p className="text-slate-600 text-sm mb-6 leading-relaxed">
              Round 1 is not complete. Are you sure you want to move to Round 2?
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowRound2Confirm(false)}
                className="px-4 py-2 rounded-lg font-semibold text-sm text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors border-none cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  stopAudio?.()
                  proceedToRoundTwo()
                }}
                className="px-4 py-2 rounded-lg font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 transition-colors border-none cursor-pointer"
              >
                Yes, Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
