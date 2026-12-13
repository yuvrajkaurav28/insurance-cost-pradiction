from fastapi import FastAPI
import joblib
import pandas as pd
from pydantic import BaseModel , Field
from typing import Literal
from fastapi.middleware.cors import CORSMiddleware

model = joblib.load('insurance_cost_model.pkl')

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Pydantic model
class insurancedata(BaseModel):
    age            : int = Field(..., gt=10, le=100)
    sex            : Literal['Male', 'Female']
    bmi            : float = Field(..., gt=0)
    children       : int = Field(..., ge=0)
    smoker         : Literal['yes', 'no']
    region         : Literal['north', 'south', 'east', 'west']

class PredictionResponse(BaseModel):
    predicted_charges: float

@app.get("/")
def greeting():
    return {"message": "Welcome to the Insurance Cost Prediction API!"}

@app.post("/predict", response_model=PredictionResponse)
def predict_insurance_cost(data: insurancedata):\


    # Convert input data to DataFrame
    input_data = pd.DataFrame([
        {
            "age"         : data.age,
            "sex"         : data.sex,
            "bmi"         : data.bmi,
            "children"    : data.children,
            "smoker"      : data.smoker,
            "region"      : data.region
        }
    ])

    # Make prediction
    predicted_charges = model.predict(input_data)[0]

    return {"predicted_charges": round(predicted_charges, 2)}