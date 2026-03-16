from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, field_validator


class LessonStatus(str, Enum):
    queued = "queued"
    uploading = "uploading"
    uploaded = "uploaded"
    extracting = "extracting"
    extracted = "extracted"
    scripting = "scripting"
    scripted = "scripted"
    voicing = "voicing"
    voiced = "voiced"
    rendering = "rendering"
    rendered = "rendered"
    quizzing = "quizzing"
    completed = "completed"
    failed = "failed"


class ScriptScene(BaseModel):
    scene: int = Field(..., ge=1, le=10)
    heading: str = Field(..., min_length=1)
    narration: str = Field(..., min_length=1)
    visual_description: str = Field(..., min_length=1)
    concept_name: Optional[str] = None
    visual_prompt: Optional[str] = None
    visual_video_url: Optional[str] = None
    page_anchor: Optional[int] = Field(default=None, ge=1)


class ScriptData(BaseModel):
    scenes: list[ScriptScene]
    reasoning_mode: str = "standard"
    reasoning_trace: list[str] = Field(default_factory=list)

    @field_validator("scenes")
    @classmethod
    def validate_scenes(cls, v: list[ScriptScene]) -> list[ScriptScene]:
        if len(v) == 0:
            raise ValueError("Script must have at least one scene")
        for i, scene in enumerate(v):
            if scene.scene != i + 1:
                raise ValueError(f"Scene numbering mismatch at index {i}")
        return v


class IngestResponse(BaseModel):
    lesson_id: str
    filename: str
    status: str


class ScriptRequest(BaseModel):
    lesson_id: str
    client_id: str
    deep_reasoning: bool = False


class ScriptResponse(BaseModel):
    lesson_id: str
    script: ScriptData
    status: str = "scripted"
    processing_time: Optional[float] = None


class ScriptUpdateRequest(BaseModel):
    lesson_id: str
    client_id: str
    script: ScriptData


class ScriptUpdateResponse(BaseModel):
    lesson_id: str
    script: ScriptData
    status: str = "scripted"


class VoiceRequest(BaseModel):
    lesson_id: str
    client_id: str


class VoiceResponse(BaseModel):
    lesson_id: str
    audio_paths: list[str]
    status: str = "voiced"


class VideoRequest(BaseModel):
    lesson_id: str
    client_id: str


class VideoResponse(BaseModel):
    lesson_id: str
    video_path: str
    video_duration: Optional[float] = None
    status: str = "rendered"


class LessonStateResponse(BaseModel):
    lesson_id: str
    status: str
    script_data: Optional[ScriptData] = None
    audio_paths: Optional[list[str]] = None
    video_path: Optional[str] = None
    video_duration: Optional[float] = None


class QuizQuestion(BaseModel):
    question: str
    options: list[str]
    correct_index: int = Field(..., ge=0, le=3)
    explanation: str


class QuizData(BaseModel):
    questions: list[QuizQuestion]


class QuizRequest(BaseModel):
    lesson_id: str
    client_id: str


class QuizSubmission(BaseModel):
    lesson_id: str
    answers: dict[str, int]


class QuizResult(BaseModel):
    score: int
    total: int
    details: list[dict]


class ChatRequest(BaseModel):
    lesson_id: str
    message: str
    page_hint: Optional[int] = None


class ChatResponse(BaseModel):
    reply: str


class VisualAnalysisRequest(BaseModel):
    lesson_id: str
    question: str
    client_id: Optional[str] = None


class VisualAnalysisResponse(BaseModel):
    reply: str
    page_anchor: Optional[int] = None
    image_url: Optional[str] = None
    retrieved_pages: list[int] = Field(default_factory=list)


class RealWorldContextRequest(BaseModel):
    lesson_id: str
    client_id: Optional[str] = None


class RealWorldContextResponse(BaseModel):
    bullets: list[str]
    citations: list[dict]
    mode: str = "fallback"


class LiveSessionRequest(BaseModel):
    lesson_id: str


class LiveSessionResponse(BaseModel):
    session_mode: str
    voice_activity_detection: str
    interruptible: bool
    notes: list[str]


class LiveTutorMessage(BaseModel):
    type: str
    text: Optional[str] = None
    lesson_id: Optional[str] = None
