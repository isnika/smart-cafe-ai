package com.smart_cafe_ai.payment_service.provider;

public class InvoiceProviderException extends RuntimeException {
    private final String errorCode;

    public InvoiceProviderException(String errorCode, String message) {
        super(message);
        this.errorCode = errorCode;
    }

    public String getErrorCode() {
        return errorCode;
    }
}
